import { isPhoneMode } from './phoneMode';
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { getDistrictName, type BuildingData } from '../data/revereCity';
import specsFile from '../data/houseSpecs.json';
import factsFile from '../data/homeFacts.json';
import roofsFile from '../data/homeRoofs.json';
import { GeomBuffersLike, releaseGeometryCpuArraysOnUpload, SpatialChunkManager } from './spatialChunks';
import { addDriveway } from './revereGround';
import { snowHold } from './groundCover';
import { homeThings, windowThings } from './houseWear';
import { season } from './season';
import { spotHash, stainMaterial, stainUv, weather, WEAR_TALL, wearGroup, wearShown, type Stain } from './wear';

/**
 * Revere's houses, modeled on the city assessor's street photos: narrow homes with the gable or
 * gambrel end facing the street, two-families with a hipped roof and attic dormer, bungalows,
 * capes with a sunporch, split ranches and duplexes, with raised front doors, stairs, lattice,
 * bays, vinyl and chain-link fences and paved yards.
 *
 * Streets checked against photos have a spec per house in houseSpecs.json. Every other house gets
 * one from guessSpec(): a likely house for its style and storeys in the property records, under
 * the kind and color of roof that the state's aerial photo shows.
 */

type RoofType = 'gable' | 'gambrel' | 'hip' | 'side' | 'flat' | 'mansard' | 'dutch';
type EntryType = 'stoop' | 'vestibule' | 'sunporch' | 'porch' | 'ground' | 'none';
type FenceType = 'vinyl' | 'chain' | 'iron' | 'picket' | 'board' | 'rail' | 'hedge' | 'brick' | 'stone' | 'none';
type DoorStyle = 'storm' | 'panel' | 'oval' | 'half';
/** 'double' has two leaves, and 'double oval' two of that kind. */
/**
 * `pane` is the glass around it: what is over it ('t' a low light, 'h' a half round one, '' nothing), after a / the sides with a narrow pane ('l', 'r', 'lr'), and how those
 * look: 'half' where they stand on a panel as high as the doorknob, 'grid' with bars, 'door' in a frame of the color of the door. 't/lr half'. They get narrower or are left out where a window or a corner is in the way.
 */
type FrontDoor = { at: number; color?: string; style?: DoorStyle | 'double' | `double ${DoorStyle}`; pane?: string };
/** The glass around a front door: how wide it is at the left and at the right, how high the light over the door, how high the door, and how far the frame reaches to each side. */
type Surround = { sides: V2; over: number; round: boolean; tall: number; low: boolean; grid: boolean; own: boolean; reach: V2 };
type RoofSide = 'left' | 'right' | 'front' | 'back';
type Skin = 'siding' | 'brick' | 'stone' | 'stucco';
/** Left edge, right edge, material, color, and from which height to which: 0 is the living floor, 1 the floor above it, -1 the ground, 'gable' up to the roof. */
type Panel = [number, number, Skin, string, number?, (number | 'gable')?];

export interface HouseSpec {
  /** gable and gambrel have that end facing the street; side has the ridge along the street, and so has dutch, the barn roof of Dutch colonials. */
  type: RoofType;
  /** Full floors above the base. The top floor of a gambrel, dutch or mansard sits inside the roof. */
  floors: number;
  /** Height of the first floor above the yard, in meters. */
  raise: number;
  wall: string;
  /** Color above the first floor, when it differs. */
  wall2?: string;
  /** 'stucco' is smooth, without boards on the walls and at the corners. */
  skin?: 'clapboard' | 'brick' | 'stucco';
  /** A color alone is painted concrete. Brick and block can have one too: 'brick #5d4c44'. */
  base?: 'concrete' | 'wall' | 'block' | 'brick' | 'posts' | string;
  trim?: string;
  roof?: string;
  pitch?: number;
  attic?: string;
  /**
   * 'full' runs the dormer across nearly the whole front of a cape. A dutch roof has one like that anyway, with the windows of the last row of
   * `front`: from here to there with two places, or 'none'. With `roofDormers` it has those instead. A mansard with 'none' has no windows.
   */
  dormer?: boolean | 'full' | 'none' | [number, number];
  /**
   * Small gabled dormers in a row, for capes whose ridge runs along the street. On a mansard how many windows its front has, at the places
   * that the last row of `front` gives if there is one.
   */
  dormers?: number;
  /**
   * Solar panels: on the side of the roof that gets the most sun, or on which ones ('left', 'right', 'front' and 'back': 'left right'), or a list of sides with from where to where
   * along each (-1 to 1, from left to right, on the left and right slope from the front to the back). 'none' where the photo from the air seems to show some and there are none.
   */
  solar?: boolean | string | [RoofSide, number?, number?][];
  shutters?: string;
  /**
   * Which windows have the shutters, where not all of them do: see awnings. Only with their names in this list ('all bow attic') are there any at bow windows
   * ('bow', or 'bow@.4' for one), at those in the gables ('attic'), in the dormers ('dormers') and in the lower level ('-1', or '-1@.4' for one).
   */
  shuttersOn?: string;
  /**
   * Awnings: what they hang over, their color, and that of the stripes if they have any. In the first part a floor stands for all its windows
   * ('0' is the living floor, '-1' the lower level), '1@.4' is one of them, and there are 'all', 'attic', 'bay', 'door', 'low' for the doors in
   * the lower level, and 'side' for the one in a side wall: 'door 1@-.4 1@.4'.
   */
  awnings?: [string, string, string?];
  /**
   * What is round at the top: 'door' has a half-round light over it, 'round' a small round window over the door, 'porch' has arches between its posts, 'dormers' the
   * windows of the dormers.
   */
  arches?: string;
  /** Color of the roof edges, where the windows have another trim. */
  fascia?: string;
  /**
   * Color of the window frames, where they differ from the boards at the corners and everything else that `trim` paints. After it 'door' for the frames of the front doors too,
   * and floors or windows as in `awnings` where only those of `front` have it: '#33363c door', '#2b2d31 1'.
   */
  frames?: string;
  /** Siding in the gable toward the street, where it differs from the wall below. */
  gableColor?: string;
  /** Windows per floor from the ground up, for example "3@-.5 1@.5". See WINDOWS for the kinds. */
  front?: string[];
  door?: FrontDoor;
  /** Another front door at the same height. Close to the first it is on the same landing, else it has steps of its own. */
  door2?: FrontDoor;
  /**
   * Front doors on the ground, in the level below the living floor, each with a walk. Where that level is too low for a door they reach up beside the living floor.
   * Goes with `entry: 'none'` where they are the only ones.
   */
  lowDoors?: FrontDoor[];
  entry?: EntryType;
  /** With 'end' they leave a porch or deck at that end of it and run down sideways, or in front of it from where `stepsAt` says. 'both' are two flights, one to each side, or from two doors that stand apart one each, away from the other. */
  stairs?: 'front' | 'left' | 'right' | 'both' | 'end left' | 'end right' | 'end both';
  rail?: string;
  /** What steps and landing are made of, whatever the rail: brick, concrete, stone or wood, with a color like that of `base`. */
  steps?: string;
  /** Width of the steps in meters. */
  stepWidth?: number;
  /** Where the steps leave a porch or deck in front, if not at the door. */
  stepsAt?: number;
  /**
   * A door in a side wall with steps toward the street: which side, how many meters behind the front, and on which floor. With less than 0 it is the front door itself,
   * in that side of the part that stands forward (`fore`, `gables`, `parts`), that many meters in front of the rest, with the look of `door`.
   */
  sideDoor?: ['left' | 'right', number?, number?];
  /** A narrow roof along the front between two floors: from, to, the floor it is under, and how far it stands out. On posts from one meter on, or on `columns` that look like this. */
  roofStrip?: [number, number, number?, number?, string?];
  /**
   * Thick columns from the ground up to the edge of the roof: from, to, how many meters before the wall, what they carry (null: the roof of the house, which reaches out that
   * far; a number: a gable as steep as that; 'flat'), how many or their places, how they look ('square', 'round', 'brick', 'stone' or 'concrete', each with a color and a width in
   * meters: 'round #eeeeea .3'), what they stand on, written the same way with its height ('brick #8a5a46 .7'), and the gable: material, color and window ('#5b6972 v').
   */
  columns?: [number, number, number, (number | 'flat' | null)?, (number | number[] | null)?, (string | null)?, (string | null)?, string?][];
  /** Two-story bay on one side of the front: position, up to how many floors, and from which one on: with 1 it hangs above the living floor. */
  bay?: [number, number, number?];
  /** A second bay, for fronts with one at each side. */
  bay2?: [number, number, number?];
  /** Pointed roofs on the bays, like small towers. Not on a second one that begins above the living floor. */
  turret?: boolean;
  /** A small pointed gable with a window over the first bay, instead of its low roof. */
  bayGable?: boolean;
  /** The upper floors of the bays in wall2, like the wall beside them. */
  bayWall2?: boolean;
  /** Siding of the bays, where they have a color of their own on all floors. */
  bayColor?: string;
  /** The bays stand on masonry like the base of the house, or hang from the living floor up with nothing below. */
  bayFoot?: 'base' | 'none';
  /** Brick or stone on the front wall and its bays only, with siding on the other sides: material, color, and up to which floor (all of them if left out). */
  facing?: ['brick' | 'stone' | 'stucco', string, number?];
  /** Parts of the front in another material, the last one on top. Brick and stone stand flush with the lower level of a raised ranch, siding hangs over it. */
  panels?: Panel[];
  /**
   * Gables on the front of a side or hipped roof: middle, half the width, color of the siding (as the wall below it if left out), pitch, and
   * how many meters that part of the house stands in front of the rest. `attic` is the window in them, '' for none. With 'hip' as its pitch
   * that part ends in a slope instead. On other roofs they stand on the edge of the porch roof. Last the window of this one, where it has another
   * than `attic` says ('' for none).
   */
  gables?: [number, number, (string | null)?, (number | 'hip' | null)?, (number | null)?, string?][];
  /**
   * Part of the front that stands forward with a roof of its own, where `gables` cannot do it: from, to, how many meters, its roof (the pitch of
   * a gable, 'flat', which `roofRail` makes a terrace, or 'lean' against the wall behind), and 1 if it is only as high as the living floor, 0 if it is
   * a room in the level below that.
   */
  fore?: [number, number, number, number | 'flat' | 'lean', number?];
  /**
   * A porch or deck along a side wall: which side, from and to how many meters behind the front, how many floors have a roof over them (0: a deck with a
   * rail), how wide in meters, where its steps are ('front': down toward the street, 'back', 'out': away from the house, 'none'), and the floor
   * it is on. From 0 it goes on around the corner from a front porch that reaches that far. A `sideDoor` there opens onto it.
   */
  sidePorch?: ['left' | 'right', number, number, number, number?, ('front' | 'back' | 'out' | 'none')?, number?];
  /**
   * A chimney: where across the front, how many meters behind it, its color, and how wide it is in meters. At -1 or 1 it stands beside the house, with 0 meters
   * in front of it. 'none' for certain: without a word about it some homes get one by chance.
   */
  chimney?: 'none' | [number, number, (string | null)?, number?];
  /** A second one. */
  chimney2?: [number, number, (string | null)?, number?];
  /** The side on which a flat roof is high, as steep as `pitch` says. */
  slant?: 'left' | 'right';
  /** Stacked front porches: left edge, right edge (-1 to 1 across the front), then how many floors have one. With 0 it is one deck with nothing above it. */
  decks?: [number, number, number];
  /** How deep they are, in meters. */
  deckOut?: number;
  /**
   * What the lowest one stands on: 'lattice', 'slats' (lying boards with gaps) or 'boards' (standing ones), each also with a color, 'posts' with the front of the house open to see behind them, or a wall: 'base' like the lower level
   * of the house, 'brick', 'block' or 'concrete' with a color, 'stone' or 'wall'. Garages and windows of the lower level are in that wall.
   */
  deckBase?: string;
  /** Thick posts for the lowest one, of brick, stone, concrete or wood with a color, or thin ornamental ones of iron. */
  deckPosts?: string;
  /** The porch roof is a gable toward the street. */
  deckGable?: boolean;
  /** Siding in that gable, where it differs from the one in the main gable. */
  deckGableColor?: string;
  /** Small gables on the edge of the porch roof, written like `gables`, on every type of house: over the steps of a wide porch. */
  porchGables?: HouseSpec['gables'];
  /** Color of closed porches and of boards on the rails. */
  deckWall?: string;
  /** The porch lies inside the front, under the roof of the house. Beside a part that stands out it goes back as far as the rest. */
  deckIn?: boolean;
  /** Leaves the top porch open to the sky with a rail around it, instead of a roof. */
  deckOpen?: boolean;
  deckColor?: string;
  /** Roof of the porches, or of a closed entry, where it differs from that of the house. */
  deckRoof?: string;
  /** Porch rails hidden behind boards: upstairs, with 'all' on the ground floor too, with 'ground' only there. */
  deckSolid?: boolean | 'all' | 'ground';
  /** Rails and posts of the porches upstairs, where they differ from those below: colors as for `rail`, 'iron' for thin ornamental posts. */
  upRail?: string;
  upPosts?: string;
  /** The floor above the porch is an enclosed room with windows on three sides; 'all' encloses the ground floor too, 'ground' only that one, 'top' only the highest. */
  deckRoom?: boolean | 'all' | 'ground' | 'top';
  /** Ground floor used as a shop: brick around the glass, with a sloped awning or a sign board over it. The front door leads to the flats. */
  shop?: { wall: string; awning?: string; sign?: string };
  /**
   * Garage doors, in the level below the living floor or, where that one is low, on the ground beside it. A list, or any door on the ground,
   * gets a driveway of its own.
   */
  garage?: number | number[];
  garageColor?: string;
  /** From here to there the ground floor is open under the roof, with posts in front and a driveway into it. */
  carport?: [number, number];
  /**
   * Balconies: from, to, floor, and how far they stand out. Less than 0 cuts them into the front instead, from that floor (0 or 1) up to the roof, with
   * 'gable' as the last value on into the gable over it. 'attic' as the floor is in the gable itself, the last value then how many meters above its foot.
   * They get a glass door where `front` has no window. In the gable their rail is that of `upRail` if there is one.
   */
  balconies?: [number, number, number | 'attic', number?, (number | 'gable')?][];
  /** A rail around a flat roof, which makes it a terrace, or on that of an open porch: colors as for `rail`. */
  roofRail?: string;
  /** White columns, four of them, from here to there across the front: how many floors tall. The roof comes out over them. */
  portico?: [number, number, number];
  /** Lower parts at one end of the front or at both. The rest of the fields describe the highest part. */
  parts?: HousePart[];
  /** Windows of a lived-in lower level, half sunk into the yard, written like a row of `front`. */
  lower?: string;
  /** Raised ranch entry: the door sits on a half landing in a tall recess, faced with brick (of the color of a brick base) or siding. */
  foyer?: 'brick' | 'wall';
  fence?: FenceType;
  fenceColor?: string;
  /** The fence, or the `yardWall`, stands only from here to there across the front, on more than one piece with a list. -1 and 1 are the ends of the lot. */
  fenceAt?: [number, number] | [number, number][];
  /**
   * A tall vinyl fence along a side of the house, with a short piece from its front end back to the wall: which side, how high (1.75 m), and its color (white). Only
   * homes that nobody has a photo of get one by chance.
   */
  sideFence?: ['left' | 'right', number?, string?];
  /**
   * A wall along the sidewalk with openings for the steps and driveways: what it is made of ('stone', 'brick', 'concrete' or 'block', also with a color, or a color
   * alone for a plastered one), how many meters high, how high the yard behind it lies (nearly as high if left out, 0 for a wall between two yards of the same
   * height), and 1 for pillars at its ends. A `fence` of iron, wood or a hedge stands on top of it. The house stands on the raised yard, so `raise` counts from
   * there, but from the driveway where a garage or a door is in the level below.
   */
  yardWall?: [string, number, (number | null)?, number?];
  yard?: 'paved' | 'grass';
  /**
   * Gables whose tip ends in a small slope: how much of their height that takes (.3), and which ones: 'roof' (as without it), 'deck' for that of
   * the porch, 'gables', 'dormers', 'fore' and 'bay'.
   */
  clip?: number | [number, string];
  /** Upper floors that hang over the living floor in front: how many meters, and from where to where. */
  overhang?: [number, number?, number?];
  /**
   * A small roof over a front door without a porch, on brackets: 'gable', 'flat', 'lean' or 'none' for certain, then its width, how far it stands out,
   * and its color.
   */
  hood?: 'none' | 'gable' | 'flat' | 'lean' | ['gable' | 'flat' | 'lean', number?, number?, string?];
  /** The hood stands on two posts instead of brackets: a color, or 'iron' for thin ornamental ones, also with a color. */
  hoodPosts?: string;
  /** Posts from the ground up under the balconies in front, written the same way. */
  balconyPosts?: string;
  /**
   * Outside stairs from a balcony in front, or from the terrace on a porch (`deckOpen`), down to the yard: along the front to the left or right, or straight toward the
   * street; the floor they come from (1), and where on it they begin: along the front that is a landing of their own before it, if not at its end.
   */
  upStairs?: ['left' | 'right' | 'front', number?, number?];
  /**
   * A room upstairs that stands out from the front, on top of a front room or porch: from, to, how many meters, its roof ('flat', 'hip', 'lean' or the pitch of a gable),
   * its windows, written like a row of `front`, and its color.
   */
  topRoom?: [number, number, number, ('flat' | 'hip' | 'lean' | number | null)?, (string | null)?, string?];
  /**
   * Dormers on the front of a hipped, side, dutch or mansard roof: where, how wide in meters, their roof, their windows side by side (letters as in `front`), color, how far
   * their wall stands in from the one below (0: one wall going up through the edge of the roof), and how high it is.
   */
  roofDormers?: [number, number, ('gable' | 'hip' | 'shed' | 'flat' | null)?, (string | null)?, (string | null)?, (number | null)?, number?][];
  /** Width of the garage doors in meters, for wide ones. */
  garageWidth?: number;
  /** A garage door in a side wall, with a driveway along the house: which side, meters from the front to its middle, width. */
  sideGarage?: ['left' | 'right', number?, number?];
  /** How high the landing of a `foyer` is above the ground, if not nearly half as high as the living floor: about 0 for a door on the ground. */
  foyerSill?: number;
  /** How high the recess of a `foyer` is above its landing, where the wall goes on over it. */
  foyerTop?: number;
  /** The window over the door of a `foyer` (a letter as in `front`, '' for none), and after a / the sides of the door that have a narrow pane ('l', 'r', 'lr'). */
  foyerPane?: string;
  /**
   * Ramp from the landing or the porch along the front to that side, or with 'front' straight toward the street in place of the steps: color of its
   * rails ('none' without), and 1 where there are no steps beside it.
   */
  ramp?: ['left' | 'right' | 'front', (string | null)?, number?];
  /**
   * Tower with a pointed roof on the front: where, 'round', 'square' or with 'eight' sides, width in meters, up to how many floors (2.4: a little
   * higher than two), from which one on, and how high its roof is.
   */
  tower?: [number, 'round' | 'square' | 'eight', number, number, number?, number?];
  /**
   * What stands behind the front part of the house, mostly higher and with a roof of its own: from where to where, `back` meters behind the front.
   * The front part ends there, unless this is narrower than two thirds of it and only rises out of it. It is a floor higher and looks like the house if
   * it says nothing else. `front` is what shows over the roof before it, from the living floor up.
   */
  behind?: HousePart;
  /** A smaller floor on top of the house, `back` meters behind its front, whose roof is a terrace with `roofRail`. */
  above?: HousePart;
  /** Where the ridge of a gable or side roof is, if not in the middle: from left to right, on a side roof from the back to the front. */
  ridge?: number;
  /** On this side the roof comes down that many meters lower than on the other. Behind also less than 0: higher there. */
  saltbox?: ['left' | 'right' | 'back', number];
  /** A part of the front that stands back on all floors, under the same roof: from, to, how many meters. */
  inset?: [number, number, number];
  /** Boards on the wall as on half-timbered houses: where (floors and 'attic' as in awnings) and their color. */
  timber?: [string, string];
  /**
   * Dormers on the slopes over the side walls of a gable, gambrel or hipped roof, in place of `dormer`, which puts one on either side: which side, from and
   * to how many meters behind the front, their roof ('shed' as without it, reaching almost up to the ridge; 'gable', 'hip' and 'flat' are small ones, 'cross' is a
   * gable as low at its edges as the main roof), the windows side by side and after a / the one in the end toward the street, color, and how far
   * their wall stands in from the one below (0 for 'shed' and 'cross': one wall going up; less than 0 hangs over it), then how high it is. 'none' for certain.
   */
  sideDormers?: 'none' | ['left' | 'right' | 'both', number, number, ('shed' | 'gable' | 'hip' | 'flat' | 'cross')?, (string | null)?, (string | null)?, (number | null)?, number?][];
  /** Siding of the dormers, or the frames of those in a mansard, where it differs from the wall. */
  dormerColor?: string;
  /**
   * A mansard with siding on its steep sides: color (null for shingles as without it), pitch of a low hipped roof on top of it instead of a flat one, and
   * 'gable' for small pointed roofs on its dormers.
   */
  slopes?: [string | null, (number | null)?, 'gable'?];
  /** Windows in the roof: where across the front and how far up its slope (0 to 1), or on a slope to one side: which, meters behind the front, how far up. */
  skylights?: ([number, number] | ['left' | 'right', number, number])[];
  /** A front corner cut off on all floors: which, how many meters of each wall, and what is in the cut: the window of each floor, or 'door'. */
  corner?: ['left' | 'right', number, string?];
  /** A garage in the bank at the sidewalk: where, how many doors, what it is made of (as `base`, 'stone' too), and the rail on top of it. */
  frontGarage?: [number, number?, (string | null)?, string?];
  /**
   * Bays and box windows in the side walls: which side, how many meters behind the front their middle is, their shape ('bay' with slanted sides, 'turret' with
   * a pointed roof on top, 'box' the picture window that `front` calls B), up to how many floors, from which one on, and how wide they are in meters.
   */
  sideBays?: ['left' | 'right', number, ('bay' | 'turret' | 'box' | null)?, (number | null)?, (number | null)?, number?][];
  /**
   * Closed rooms and porches outside of a side wall, mostly a small side entry: which side, from and to how many meters behind the front, how wide (1.7 m), their
   * roof ('flat', 'lean' down from the wall, 'gable' with its ridge away from the house, 'front' with a gable toward the street), where the door is ('front' toward
   * the street, 'side' or 'none'), the windows side by side in the outer wall and after a / those toward the street ('glass' for panes all around), the floor
   * (0 is the living floor, -1 the ground), what it stands on, written like `deckBase`, and how many floors high it is.
   */
  sideRooms?: ['left' | 'right', number, number, (number | null)?, ('flat' | 'lean' | 'gable' | 'front' | null)?, ('front' | 'side' | 'none' | null)?, (string | null)?, (number | null)?, (string | null)?, number?][];
  /** Siding of those rooms, where it differs from the wall. */
  roomColor?: string;
  /**
   * Shrubs along the front: 'round' and 'tall' ones and a 'hedge', all clipped and green all year, or a loose 'bush', from where to where, how high in meters, how
   * many, and their color. They leave out doors, steps and driveways by themselves. 'none' for certain: without a word about it lawns get some by chance.
   */
  shrubs?: 'none' | ['round' | 'tall' | 'hedge' | 'bush', number, number, (number | null)?, (number | null)?, string?][];
  /** Windows of closed porches, for each floor from the living floor up like a row of `front`; '' for none, null for a full row of them. */
  deckRows?: (string | null)[];
  /** Below this many meters above the ground the masonry under the house is of another kind: written like `base`, concrete if left out. */
  baseFoot?: [number, string?];
  /** Small windows in the masonry below the living floor, however low that is, written like a row of `front`. */
  cellar?: string;
  /** Garage doors with a round top. */
  garageArch?: boolean;
  /** The awnings over doors are round like a barrel. */
  roundAwning?: boolean;
  /** What the part that stands forward (`fore`) or a sunporch stands on, written like `deckBase`: 'lattice', 'slats', 'boards' or masonry. */
  foreBase?: string;
  /** Siding in the gable of the part that stands forward (`fore`). */
  foreColor?: string;
  /** How many meters the house stands further to the right than its outline on the map, to the left with less than 0. */
  shift?: number;
  /** Real width and depth, where the map outline is off. */
  size?: [number, number];
  /** How far the front wall stands behind the outline, where the outline takes in the porch or the bays. */
  back?: number;
  /** One-story shop built onto the right side: width, then wall color. */
  wing?: [number, string];
  /** Direction the front faces, for corner houses the map turns toward the wrong street. */
  face?: number;
  /** Little room out front: a shallow step instead of a landing. */
  tight?: boolean;
  /** No side fence or bins, for yards that end at a street. */
  bare?: boolean;
  /** A street runs at an angle across the yard or around its corner, so paving and parked cars are measured against it. */
  edge?: boolean;
}

/**
 * A part of a house with a roof of its own, from one place on the front to another; one of the two is an end, -1 or 1. Positions count across
 * the whole front in here too. Doors, garages, porches, gables, panels and carports of the house go to the part they stand in. Anything given
 * here is the part's own, and so are its windows (`front`) unless its floor is as high as that of the house. One floor on the ground, under the
 * same kind of roof, is what it has if nothing is said. `back` is how far it stands behind the front of the house, less than 0 in front of it.
 */
export interface HousePart extends Partial<HouseSpec> {
  span: [number, number];
}

type V3 = [number, number, number];
type V2 = [number, number];
/** Where a walk to the street begins, with true where that is below a raised yard. */
type Walk = [number, number, true?];
/** A wall along the sidewalk: points along its front, how high the yard behind it is, that height at a spot, and where the house ends that yard. */
interface Bank {
  brow: V2[];
  fill: number;
  sod: (x: number, z: number) => number;
  back: (x: number) => number;
}
type Rgb = [number, number, number];
/**
 * Outside stairs from an upper deck: the side they run down to (0 straight toward the street), where they begin (at the near corner of their upper end), how wide they are,
 * their height there, how many steps and how high each of them is, how deep the ground at their foot lies, and whether they begin at a landing in front of the deck.
 */
type Flight = { s: -1 | 0 | 1; x: number; z: number; wide: number; y: number; n: number; rise: number; foot: number; land: boolean };
/** How deep the steps of outside stairs to an upper floor are. */
const UP_RUN = 0.22;
type Face = 'f' | 'k' | 'l' | 'r';
interface Buf extends GeomBuffersLike {
  colors: number[];
  /** Leaves this buffer empty, for a pass that draws only the others. */
  off?: boolean;
  /** One more number from 0 to 1 per corner: how high above the ground a wall is there, or how strong a stain. */
  fourth?: number[];
}

const newBuf = (): Buf => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });
const FLOOR = 2.7;

// ---------------------------------------------------------------- texture atlas

export const COLS = 8;
export const ROWS = 4;
const CELL = 256;
export const CELLS = {
  solid: 0, win: 1, winBlind: 2, winPair: 3, winPicture: 4, winSmall: 5, winDark: 6, doorStorm: 7,
  doorPanel: 8, doorOval: 9, doorHalf: 10, garage: 11, lattice: 12, balusters: 13, iron: 14, chain: 15,
  vinyl: 16, brick: 17, concrete: 18, shutter: 19, block: 20, asphalt: 21, hedge: 22, picket: 23,
  slider: 24, vent: 25, porchFloor: 26, shop: 27, shopDoor: 28, footing: 29, meter: 30, solar: 31,
} as const;
type Cell = keyof typeof CELLS;

/** Window kinds used in HouseSpec.front: atlas cell, width and height in meters. */
const WINDOWS: Record<string, [Cell, number, number]> = {
  '1': ['win', 0.92, 1.5],
  b: ['winBlind', 0.92, 1.5],
  d: ['winDark', 0.92, 1.5],
  a: ['winBlind', 0.92, 1.5], // with an air conditioner
  '2': ['winPair', 1.75, 1.45],
  '3': ['winPicture', 2.5, 1.45],
  s: ['winSmall', 0.8, 0.62],
  v: ['vent', 0.5, 0.6],
  r: ['win', 1.3, 1.15], // with a half round on top
  o: ['winDark', 0.8, 0.8], // round, or with eight sides
  h: ['winDark', 1.3, 0.65], // half round
  g: ['slider', 1.7, 2.05], // a glass door, down to the floor
};

/** What the names of colors stand for. */
const NAMED: Record<string, string> = { white: '#f1f1ee', iron: '#26282b', red: '#7d2f2a', brown: '#6d4a35', gray: '#8f9398' };

/** Color and picture of a railing by the name `rail` gives it. */
const railOf = (name: string): [Rgb, Cell] => [name === 'none' ? NO_RAIL : rgb(NAMED[name] ?? name), name === 'iron' ? 'iron' : 'balusters'];

/** The share of the homes without a photo that try for a tall fence beside the house. One in five has it then: not everywhere is there room for it. */
const SIDE_FENCES = 0.265;

/** Colors of steps where only the material is given. */
export const STEPS: Record<string, string> = { brick: '#96604e', concrete: '#a9a69f', stone: '#8f8779', wood: '#8d7358' };

/** Whether a list like that of `awnings` names something: a door, a floor, or a window on it. */
const names = (list: string | undefined, what: string | number, at = 9): boolean =>
  !!list?.split(' ').some((t) => t === `${what}` || (typeof what === 'number' && (t === 'all' || (t.startsWith(`${what}@`) && Math.abs(Number(t.slice(t.indexOf('@') + 1)) - at) < 0.13))));

/** How much of the height of a gable the slope at its tip takes, on this kind of gable. */
const tipOf = ({ clip }: HouseSpec, what: string): number => (clip === undefined ? 0 : typeof clip === 'number' ? (what === 'roof' ? clip : 0) : names(clip[1], what) ? clip[0] : 0);

export function rand(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawAtlas(): { color: HTMLCanvasElement; glow: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const make = (fill: string): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = COLS * CELL;
    c.height = ROWS * CELL;
    const g = c.getContext('2d')!;
    g.fillStyle = fill;
    g.fillRect(0, 0, c.width, c.height);
    return [c, g];
  };
  const [color, g] = make('#ffffff');
  const [glow, e] = make('#000000');
  const [rough, r] = make('#d0d0d0');
  const at = (cell: Cell): [number, number] => [(CELLS[cell] % COLS) * CELL, Math.floor(CELLS[cell] / COLS) * CELL];
  const R = rand(7);

  // A sash: white frame, dark glass reflecting the sky, a curtain or blinds, and a meeting rail
  const pane = (x: number, y: number, w: number, h: number, dress: 'curtain' | 'blind' | 'none', split = true, lit = 0.8): void => {
    const sky = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    sky.addColorStop(0, '#7f95a6');
    sky.addColorStop(0.45, '#3c4854');
    sky.addColorStop(1, '#222a32');
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
    if (dress === 'curtain') {
      g.fillStyle = 'rgba(232,229,220,0.62)';
      g.fillRect(x, y, w * 0.24, h);
      g.fillRect(x + w * 0.76, y, w * 0.24, h);
      g.fillStyle = 'rgba(232,229,220,0.45)';
      g.fillRect(x, y, w, h * 0.2);
    } else if (dress === 'blind') {
      g.fillStyle = 'rgba(224,224,220,0.7)';
      g.fillRect(x, y, w, h * 0.52);
      g.fillStyle = 'rgba(120,124,128,0.35)';
      for (let k = 0; k < 14; k++) g.fillRect(x, y + (h * 0.52 * k) / 14, w, 2);
    }
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.beginPath();
    g.moveTo(x + w * 0.1, y + h);
    g.lineTo(x + w * 0.5, y);
    g.lineTo(x + w * 0.72, y);
    g.lineTo(x + w * 0.32, y + h);
    g.fill();
    if (split) {
      g.fillStyle = '#f7f7f5';
      g.fillRect(x, y + h * 0.48, w, 9);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x, y + h * 0.48 + 9, w, 3);
    }
    e.fillStyle = `rgba(255,206,130,${lit})`;
    e.fillRect(x, y, w, h);
    r.fillStyle = '#262626';
    r.fillRect(x, y, w, h);
  };
  const frame = (cell: Cell, cols: number[], dress: 'curtain' | 'blind' | 'none', split = true, lit = 0.8): void => {
    const [x, y] = at(cell);
    g.fillStyle = '#fbfbf9';
    g.fillRect(x, y, CELL, CELL);
    g.strokeStyle = 'rgba(60,60,60,0.35)';
    g.lineWidth = 4;
    g.strokeRect(x + 4, y + 4, CELL - 8, CELL - 8);
    const pad = 22;
    const total = cols.reduce((a, b) => a + b, 0);
    let cx = x + pad;
    for (const c of cols) {
      const w = ((CELL - pad * 2 - (cols.length - 1) * 12) * c) / total;
      pane(cx, y + pad, w, CELL - pad * 2, dress, split && c < 2, lit);
      cx += w + 12;
    }
  };
  frame('win', [1], 'curtain');
  frame('winBlind', [1], 'blind', true, 0.35);
  frame('winDark', [1], 'none', true, 0.0);
  frame('winPair', [1, 1], 'curtain');
  frame('winPicture', [1, 2.4, 1], 'curtain');
  frame('winSmall', [1, 1], 'none', false, 0.2);
  frame('slider', [1, 1], 'blind', false, 0.5);

  // Shop glass: a deep room with shelves and lights inside, in a slim metal frame
  for (const [cell, seed] of [['shop', 3], ['shopDoor', 8]] as const) {
    const [x, y] = at(cell);
    const S = rand(seed);
    g.fillStyle = '#f4f4f4';
    g.fillRect(x, y, CELL, CELL);
    const pad = cell === 'shop' ? 7 : 26;
    const [w, h] = [CELL - pad * 2, CELL - pad * 2];
    const room = g.createLinearGradient(x, y, x, y + CELL);
    room.addColorStop(0, '#5d6468');
    room.addColorStop(0.3, '#6f6a60');
    room.addColorStop(1, '#2c2b2b');
    g.fillStyle = room;
    g.fillRect(x + pad, y + pad, w, h);
    e.fillStyle = 'rgba(255,214,150,0.55)';
    e.fillRect(x + pad, y + pad, w, h);
    r.fillStyle = '#242424';
    r.fillRect(x + pad, y + pad, w, h);
    for (let k = 0; k < 5; k++) {
      g.fillStyle = 'rgba(255,240,205,0.75)';
      g.fillRect(x + pad + 14 + k * (w / 5), y + pad + 16 + (k % 2) * 8, w / 9, 5);
    }
    for (let row = 0; row < 3; row++) {
      const sy = y + pad + h * (0.46 + row * 0.18);
      for (let bx = x + pad + 6; bx < x + pad + w - 14; ) {
        const bw = 7 + S() * 17;
        const bh = h * (0.06 + S() * 0.09);
        g.fillStyle = ['#8c5a48', '#a89c7c', '#5f7280', '#7a8a66', '#b9b4a8', '#83505a'][Math.floor(S() * 6)];
        g.globalAlpha = 0.55;
        g.fillRect(bx, sy - bh, Math.min(bw, x + pad + w - bx), bh);
        bx += bw + 3;
      }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(20,20,20,0.6)';
      g.fillRect(x + pad, sy, w, 4);
    }
    g.fillStyle = 'rgba(170,195,215,0.16)';
    g.beginPath();
    g.moveTo(x + pad, y + pad + h * 0.7);
    g.lineTo(x + pad + w * 0.6, y + pad);
    g.lineTo(x + pad + w, y + pad);
    g.lineTo(x + pad + w * 0.25, y + pad + h);
    g.lineTo(x + pad, y + pad + h);
    g.fill();
    if (cell === 'shopDoor') {
      g.fillStyle = '#e9e9e9';
      g.fillRect(x + pad, y + CELL * 0.56, w, 12);
      g.fillStyle = '#c9c9c9';
      g.fillRect(x + CELL - pad - 16, y + CELL * 0.42, 7, 62);
    }
  }

  // Doors are drawn light so the paint color can be multiplied in
  const door = (cell: Cell, body: (x: number, y: number) => void): void => {
    const [x, y] = at(cell);
    g.fillStyle = '#f2f2f2';
    g.fillRect(x, y, CELL, CELL);
    body(x, y);
    g.fillStyle = '#9a8f6a';
    g.beginPath();
    g.arc(x + CELL - 34, y + CELL * 0.54, 7, 0, 7);
    g.fill();
  };
  const glass = (x: number, y: number, w: number, h: number): void => {
    const s = g.createLinearGradient(x, y, x + w, y + h);
    s.addColorStop(0, '#8fa1ad');
    s.addColorStop(1, '#39434c');
    g.fillStyle = s;
    g.fillRect(x, y, w, h);
    e.fillStyle = 'rgba(255,206,130,0.45)';
    e.fillRect(x, y, w, h);
    r.fillStyle = '#2c2c2c';
    r.fillRect(x, y, w, h);
  };
  const panelLine = (x: number, y: number, w: number, h: number): void => {
    g.strokeStyle = 'rgba(0,0,0,0.28)';
    g.lineWidth = 5;
    g.strokeRect(x, y, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 2;
    g.strokeRect(x + 5, y + 5, w - 4, h - 4);
  };
  door('doorStorm', (x, y) => glass(x + 40, y + 26, CELL - 80, CELL - 80));
  door('doorPanel', (x, y) => {
    for (const [px, py, w, h] of [[36, 22, 80, 46], [140, 22, 80, 46], [36, 88, 80, 74], [140, 88, 80, 74], [36, 182, 80, 56], [140, 182, 80, 56]]) panelLine(x + px, y + py, w, h);
  });
  door('doorOval', (x, y) => {
    g.save();
    g.beginPath();
    g.ellipse(x + CELL / 2, y + 100, 52, 76, 0, 0, 7);
    g.clip();
    glass(x + 70, y + 20, 116, 160);
    g.restore();
    panelLine(x + 44, y + 194, CELL - 88, 44);
  });
  door('doorHalf', (x, y) => {
    glass(x + 40, y + 24, CELL - 80, 96);
    g.fillStyle = '#f2f2f2';
    g.fillRect(x + CELL / 2 - 4, y + 24, 8, 96);
    g.fillRect(x + 40, y + 68, CELL - 80, 7);
    panelLine(x + 36, y + 144, 80, 90);
    panelLine(x + 140, y + 144, 80, 90);
  });
  {
    const [x, y] = at('garage');
    g.fillStyle = '#f4f4f2';
    g.fillRect(x, y, CELL, CELL);
    for (let row = 0; row < 4; row++) for (let c = 0; c < 4; c++) {
      const px = x + 8 + c * 61;
      const py = y + 8 + row * 62;
      if (row === 0) glass(px + 5, py + 8, 48, 40);
      else panelLine(px + 5, py + 6, 48, 46);
    }
  }

  // See-through cells: what isn't drawn is cut out by the alpha test
  const cut = (cell: Cell, body: (x: number, y: number) => void): void => {
    const [x, y] = at(cell);
    g.clearRect(x, y, CELL, CELL);
    g.save();
    g.beginPath();
    g.rect(x, y, CELL, CELL);
    g.clip();
    body(x, y);
    g.restore();
  };
  cut('lattice', (x, y) => {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 13;
    for (let k = -CELL; k < CELL * 2; k += 42) {
      g.beginPath();
      g.moveTo(x + k, y);
      g.lineTo(x + k + CELL, y + CELL);
      g.moveTo(x + k, y);
      g.lineTo(x + k - CELL, y + CELL);
      g.stroke();
    }
    g.lineWidth = 22;
    g.strokeRect(x + 4, y + 4, CELL - 8, CELL - 8);
  });
  const bars = (cell: Cell, step: number, w: number, top: number, ends: boolean): void =>
    cut(cell, (x, y) => {
      g.fillStyle = '#ffffff';
      g.fillRect(x, y + top, CELL, w * 2.1);
      g.fillRect(x, y + CELL - 34, CELL, w * 1.5);
      for (let k = step / 2; k < CELL; k += step) g.fillRect(x + k - w / 2, y + (ends ? 4 : top), w, CELL);
    });
  bars('balusters', 25.6, 9, 4, false);
  bars('iron', 25.6, 6, 26, true);
  cut('picket', (x, y) => {
    g.fillStyle = '#ffffff';
    for (let k = 0; k < 8; k++) {
      const px = x + k * 32 + 5;
      g.fillRect(px, y + 22, 22, CELL);
      g.beginPath();
      g.moveTo(px, y + 23);
      g.lineTo(px + 11, y + 4);
      g.lineTo(px + 22, y + 23);
      g.fill();
    }
    g.fillStyle = '#e6e6e6';
    g.fillRect(x, y + 70, CELL, 16);
    g.fillRect(x, y + 190, CELL, 16);
  });
  cut('chain', (x, y) => {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 5;
    for (let k = -CELL; k < CELL * 2; k += 32) {
      g.beginPath();
      g.moveTo(x + k, y);
      g.lineTo(x + k + CELL, y + CELL);
      g.moveTo(x + k, y);
      g.lineTo(x + k - CELL, y + CELL);
      g.stroke();
    }
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(x, y + 8);
    g.lineTo(x + CELL, y + 8);
    g.moveTo(x + 6, y);
    g.lineTo(x + 6, y + CELL);
    g.stroke();
  });

  const speckle = (cell: Cell, base: string, dark: string, light: string, n: number, size: number): [number, number] => {
    const [x, y] = at(cell);
    g.fillStyle = base;
    g.fillRect(x, y, CELL, CELL);
    for (let k = 0; k < n; k++) {
      g.fillStyle = R() < 0.5 ? dark : light;
      const s = size * (0.4 + R());
      g.fillRect(x + R() * (CELL - s), y + R() * (CELL - s), s, s);
    }
    return [x, y];
  };
  /** Dirt that splashes up and stays, darkest at the foot. `share` is how far up it reaches. */
  const damp = (x: number, y: number, share: number): void => {
    for (let k = 0; k < CELL; k += 4) {
      const tall = CELL * share * (0.62 + 0.2 * Math.sin((k / CELL) * Math.PI * 2 + 1) + 0.18 * Math.sin((k / CELL) * Math.PI * 6) + 0.12 * R());
      const s = g.createLinearGradient(0, y + CELL - tall, 0, y + CELL);
      s.addColorStop(0, 'rgba(52,45,33,0)');
      s.addColorStop(0.5, 'rgba(52,45,33,0.20)');
      s.addColorStop(1, 'rgba(46,42,32,0.46)');
      g.fillStyle = s;
      g.fillRect(x + k, y + CELL - tall, 4, tall);
    }
  };
  speckle('concrete', '#f0f0ee', 'rgba(0,0,0,0.06)', 'rgba(255,255,255,0.12)', 900, 7);
  speckle('asphalt', '#f0f0f0', 'rgba(0,0,0,0.12)', 'rgba(255,255,255,0.12)', 1600, 5);
  speckle('hedge', '#d8d8d8', 'rgba(0,0,0,0.42)', 'rgba(255,255,255,0.35)', 2600, 11);
  {
    const [x, y] = speckle('brick', '#e9e4df', 'rgba(0,0,0,0.05)', 'rgba(255,255,255,0.1)', 300, 6);
    for (let row = 0; row < 16; row++) for (let c = -1; c < 5; c++) {
      const v = 200 + Math.floor(R() * 45);
      g.fillStyle = `rgb(${v},${v - 8},${v - 12})`;
      const bx = x + c * 64 + (row % 2) * 32;
      const x0 = Math.max(x, bx + 2);
      const x1 = Math.min(x + CELL, bx + 62);
      if (x1 > x0) g.fillRect(x0, y + row * 16 + 2, x1 - x0, 12);
    }
  }
  {
    const [x, y] = speckle('block', '#ededeb', 'rgba(0,0,0,0.05)', 'rgba(255,255,255,0.1)', 400, 9);
    // The outer blocks reach past the cell; without the edge their joints end up on the asphalt of the driveways
    g.save();
    g.beginPath();
    g.rect(x, y, CELL, CELL);
    g.clip();
    g.strokeStyle = 'rgba(0,0,0,0.28)';
    g.lineWidth = 4;
    for (let row = 0; row < 4; row++) for (let c = -1; c < 3; c++) g.strokeRect(x + c * 128 + (row % 2) * 64, y + row * 64, 128, 64);
    g.restore();
    damp(x, y, 0.42);
  }
  {
    // Foundations: poured in boards, patched and cracked, and damp at the foot
    const [x, y] = speckle('footing', '#efeeea', 'rgba(0,0,0,0.05)', 'rgba(255,255,255,0.12)', 1100, 8);
    g.save();
    g.beginPath();
    g.rect(x, y, CELL, CELL);
    g.clip();
    g.fillStyle = 'rgba(0,0,0,0.07)';
    for (let row = 1; row < 5; row++) g.fillRect(x, y + row * 52 + (row % 2) * 5, CELL, 2);
    g.fillStyle = 'rgba(255,252,244,0.30)';
    g.fillRect(x + 150, y + 40, 62, 74);
    g.fillStyle = 'rgba(60,50,38,0.10)';
    for (let k = 0; k < 9; k++) g.fillRect(x + 12 + R() * 220, y, 3 + R() * 13, 60 + R() * 150);
    g.strokeStyle = 'rgba(40,35,30,0.30)';
    g.lineWidth = 1.1;
    let [cx, cy] = [x + 66, y];
    g.beginPath();
    g.moveTo(cx, cy);
    while (cy < y + CELL * 0.7) g.lineTo((cx += (R() - 0.5) * 14), (cy += 8 + R() * 14));
    g.stroke();
    damp(x, y, 0.5);
    g.restore();
  }
  {
    // Face of an electric meter: a glass dome with its dial behind
    const [x, y] = at('meter');
    g.fillStyle = '#8f9292';
    g.fillRect(x, y, CELL, CELL);
    for (const [r_, tone] of [[122, '#6d7071'], [108, '#c9cdcc'], [92, '#3b4042']] as const) {
      g.fillStyle = tone;
      g.beginPath();
      g.arc(x + 128, y + 128, r_, 0, 7);
      g.fill();
    }
    g.fillStyle = '#d5d6cf';
    g.fillRect(x + 72, y + 92, 112, 44);
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fillRect(x + 80, y + 52, 60, 14);
  }
  {
    const [x, y] = at('vinyl');
    g.fillStyle = '#fafafa';
    g.fillRect(x, y, CELL, CELL);
    g.fillStyle = 'rgba(0,0,0,0.10)';
    for (let k = 1; k < 9; k++) g.fillRect(x + k * 28, y + 24, 2, CELL - 40);
    g.fillRect(x, y + 22, CELL, 4);
    g.fillRect(x, y + CELL - 20, CELL, 4);
    // Green and gray near the ground, where the grass keeps it wet
    const s = g.createLinearGradient(0, y + CELL * 0.45, 0, y + CELL);
    s.addColorStop(0, 'rgba(92,98,72,0)');
    s.addColorStop(1, 'rgba(82,86,62,0.34)');
    g.fillStyle = s;
    g.fillRect(x, y + CELL * 0.45, CELL, CELL * 0.55);
  }
  for (const [cell, n] of [['shutter', 16], ['vent', 9]] as const) {
    const [x, y] = at(cell);
    g.fillStyle = '#f0f0f0';
    g.fillRect(x, y, CELL, CELL);
    g.fillStyle = 'rgba(0,0,0,0.30)';
    for (let k = 0; k < n; k++) if (cell === 'vent' || Math.abs(k - n / 2) > 0.6) g.fillRect(x + 34, y + 20 + (k * (CELL - 40)) / n, CELL - 68, (CELL - 40) / n / 2.4);
  }
  {
    // Two solar panels side by side: dark cells behind glass in thin metal frames
    const [x, y] = at('solar');
    g.fillStyle = '#7d838a';
    g.fillRect(x, y, CELL, CELL);
    for (const px of [x + 3, x + CELL / 2 + 2]) {
      const glass = g.createLinearGradient(px, y, px + 90, y + CELL);
      glass.addColorStop(0, '#141b2b');
      glass.addColorStop(1, '#0a0e17');
      g.fillStyle = glass;
      g.fillRect(px, y + 4, CELL / 2 - 5, CELL - 8);
      g.fillStyle = 'rgba(128,146,178,0.3)';
      for (let k = 1; k < 6; k++) g.fillRect(px + (k * (CELL / 2 - 5)) / 6 - 0.5, y + 4, 1, CELL - 8);
      for (let k = 1; k < 10; k++) g.fillRect(px, y + 4 + (k * (CELL - 8)) / 10 - 0.5, CELL / 2 - 5, 1);
    }
  }
  {
    const [x, y] = at('porchFloor');
    g.fillStyle = '#ececec';
    g.fillRect(x, y, CELL, CELL);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let k = 0; k < 10; k++) g.fillRect(x + k * 25.6, y, 3, CELL);
  }
  return { color, glow, rough };
}

function repeating(size: number, draw: (g: CanvasRenderingContext2D) => void, srgb: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Vinyl clapboard: 8 boards per tile, and one tile is 0.88 m. */
export const CLAP_TILE = 0.88;
export const BRICK_TILE = 1.0;

function clapboard(): { map: THREE.Texture; normal: THREE.Texture } {
  const R = rand(3);
  const map = repeating(256, (g) => {
    for (let b = 0; b < 8; b++) {
      const y = b * 32;
      const s = g.createLinearGradient(0, y, 0, y + 32);
      s.addColorStop(0, '#dedede');
      s.addColorStop(0.12, '#f4f4f4');
      s.addColorStop(0.82, '#fbfbfb');
      s.addColorStop(0.9, '#ffffff');
      s.addColorStop(0.91, '#a9a9a9');
      s.addColorStop(1, '#8f8f8f');
      g.fillStyle = s;
      g.fillRect(0, y, 256, 32);
      for (let k = 0; k < 10; k++) {
        g.fillStyle = `rgba(0,0,0,${R() * 0.035})`;
        g.fillRect(R() * 256, y + R() * 28, 60 + R() * 120, 1 + R() * 2);
      }
    }
  }, true);
  const normal = repeating(256, (g) => {
    for (let b = 0; b < 8; b++) {
      g.fillStyle = 'rgb(128,146,250)';
      g.fillRect(0, b * 32, 256, 32);
      g.fillStyle = 'rgb(128,48,205)';
      g.fillRect(0, b * 32 + 28, 256, 4);
    }
  }, false);
  return { map, normal };
}

function brickwork(): { map: THREE.Texture; normal: THREE.Texture } {
  const R = rand(5);
  const map = repeating(256, (g) => {
    g.fillStyle = '#cfc8c0';
    g.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 14; row++) for (let c = -1; c < 5; c++) {
      const v = 196 + Math.floor(R() * 56);
      g.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
      g.fillRect(c * 56 + (row % 2) * 28 + 2, (row * 256) / 14 + 1.5, 52, 256 / 14 - 3.4);
    }
  }, true);
  const normal = repeating(256, (g) => {
    g.fillStyle = 'rgb(128,128,240)';
    g.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 14; row++) {
      g.fillStyle = 'rgb(128,70,215)';
      g.fillRect(0, (row * 256) / 14, 256, 2.5);
    }
  }, false);
  return { map, normal };
}

// ---------------------------------------------------------------- one house

const colorCache = new Map<string, Rgb>();
/** Stands for `rail: 'none'`: steps and porches without a railing. */
const NO_RAIL: Rgb = [1, 1, 1];

export function rgb(hex: string, k = 1): Rgb {
  let c = colorCache.get(hex);
  if (!c) {
    const t = new THREE.Color(hex);
    c = [t.r, t.g, t.b];
    colorCache.set(hex, c);
  }
  return k === 1 ? c : [c[0] * k, c[1] * k, c[2] * k];
}

const WHITE = '#f1f1ee';

/** What a grown lawn looks like from the street, by season. */
const lawnColor = (): Rgb => rgb({ spring: '#5f6d35', summer: '#56653a', fall: '#646338', winter: '#6f6749' }[season()]);

/** How far out the front of a wall along the sidewalk is at a spot. */
const browAt = (brow: V2[], x: number): number => {
  const i = Math.max(1, Math.min(brow.length - 1, brow.findIndex((p) => p[0] >= x) < 0 ? brow.length - 1 : brow.findIndex((p) => p[0] >= x)));
  const [p, q] = [brow[i - 1], brow[i]];
  return p[1] + (q[1] - p[1]) * Math.max(0, Math.min(1, (x - p[0]) / (q[0] - p[0])));
};

/** The pieces of a front that `fenceAt` names, from left to right, none if it says nothing. The ends of the front stand for those of the lot. */
const fenced = ({ fenceAt }: HouseSpec): V2[] | null =>
  fenceAt ? ((typeof fenceAt[0] === 'number' ? [fenceAt] : fenceAt) as V2[]).map(([a, b]): V2 => [a <= -0.99 ? -99 : a, b >= 0.99 ? 99 : b]).sort((p, q) => p[0] - q[0]) : null;

/** Whether the second front door is between two places on a front, and the first is not. */
const onlySecond = ({ door, door2 }: HouseSpec, a: number, b: number): boolean => !!door2 && door2.at >= a && door2.at <= b && !((door?.at ?? 0.5) >= a && (door?.at ?? 0.5) <= b);

/** Whether the front door is in the side of a part that stands forward. */
const doorAside = ({ sideDoor }: HouseSpec): boolean => (sideDoor?.[1] ?? 0) < 0;

/** What stands between two places on a front, as a front of its own with positions from -1 to 1. */
function share(spec: HouseSpec, a: number, b: number): HouseSpec {
  const to = (x: number): number => ((x - a) * 2) / (b - a) - 1;
  const has = (x: number): boolean => x >= a && x <= b;
  const span = <T extends [number, number, ...unknown[]]>(s: T | undefined): T | undefined =>
    s && has((s[0] + s[1]) / 2) ? ([Math.max(-1, to(s[0])), Math.min(1, to(s[1])), ...s.slice(2)] as T) : undefined;
  const row = (r: string): string => r.split(' ').flatMap((t) => (has(Number(t.slice(2))) ? [t.slice(0, 2) + to(Number(t.slice(2))).toFixed(3)] : [])).join(' ');
  const bay = (v?: [number, number, number?]): [number, number, number?] | undefined => v && has(v[0]) ? [to(v[0]), v[1], v[2]] : undefined;
  const stack = (c: HouseSpec['chimney']): HouseSpec['chimney'] => (Array.isArray(c) ? (has(c[0]) ? [to(c[0]), c[1], c[2], c[3]] : undefined) : c);
  const gables = (list: HouseSpec['gables']): HouseSpec['gables'] => list?.filter((g) => has(g[0])).map((g) => [to(g[0]), (g[1] * 2) / (b - a), ...g.slice(2)] as NonNullable<HouseSpec['gables']>[number]);
  // A part with only the second front door has that one as its own
  const alone = onlySecond(spec, a, b);
  const door = alone ? spec.door2! : spec.door ?? { at: 0.5 };
  const garage = [spec.garage ?? []].flat().filter(has).map(to);
  const lowDoors = spec.lowDoors?.filter((d) => has(d.at)).map((d) => ({ ...d, at: to(d.at) }));
  const decks = span(spec.decks);
  const list = (l: string | undefined): string | undefined => l?.split(' ').flatMap((t) => {
    const [what, x] = t.split('@');
    return x === undefined ? [t] : has(Number(x)) ? [`${what}@${to(Number(x)).toFixed(3)}`] : [];
  }).join(' ');
  return {
    ...spec, parts: undefined, decks, awnings: spec.awnings && [list(spec.awnings[0])!, ...spec.awnings.slice(1)] as HouseSpec['awnings'], shuttersOn: list(spec.shuttersOn), frames: list(spec.frames),
    upStairs: spec.upStairs && (spec.upStairs[2] === undefined ? spec.upStairs : has(spec.upStairs[2]) ? [spec.upStairs[0], spec.upStairs[1], to(spec.upStairs[2])] : undefined),
    topRoom: span(spec.topRoom)?.map((e, i) => (i === 4 && typeof e === 'string' ? row(e) : e)) as HouseSpec['topRoom'],
    fore: span(spec.fore), chimney: stack(spec.chimney), chimney2: stack(spec.chimney2) as HouseSpec['chimney2'],
    balconies: spec.balconies?.map(span).filter((e) => e !== undefined), stepsAt: spec.stepsAt === undefined ? undefined : to(spec.stepsAt),
    roofStrip: span(spec.roofStrip), sideDoor: spec.sideDoor && !doorAside(spec) && (spec.sideDoor[0] === 'left' ? a < -0.99 : b > 0.99) ? spec.sideDoor : undefined,
    columns: spec.columns?.map((e) => span(e)).filter((e) => e !== undefined).map((e) => (Array.isArray(e[4]) ? [...e.slice(0, 4), e[4].map(to), ...e.slice(5)] as typeof e : e)), bay: bay(spec.bay), bay2: bay(spec.bay2), portico: span(spec.portico), carport: span(spec.carport),
    front: spec.front?.map(row), lower: spec.lower === undefined ? undefined : row(spec.lower),
    door: { ...door, at: Math.max(-1, Math.min(1, to(door.at))) }, entry: doorAside(spec) && !decks ? 'none' : alone && !decks && spec.entry !== 'ground' && spec.entry !== 'none' ? 'stoop' : has(door.at) || decks ? spec.entry : 'none',
    sidePorch: spec.sidePorch && (spec.sidePorch[0] === 'left' ? a < -0.99 : b > 0.99) ? spec.sidePorch : undefined,
    door2: spec.door2 && !alone && has(spec.door2.at) ? { ...spec.door2, at: to(spec.door2.at) } : undefined, lowDoors: lowDoors?.length ? lowDoors : undefined, garage: garage.length ? garage : undefined,
    roofDormers: spec.roofDormers?.filter((e) => has(e[0])).map((e) => [to(e[0]), ...e.slice(1)] as NonNullable<HouseSpec['roofDormers']>[number]),
    tower: spec.tower && has(spec.tower[0]) ? [to(spec.tower[0]), ...spec.tower.slice(1)] as HouseSpec['tower'] : undefined,
    behind: spec.behind && { ...spec.behind, span: [to(spec.behind.span[0]), to(spec.behind.span[1])] }, above: spec.above && { ...spec.above, span: [to(spec.above.span[0]), to(spec.above.span[1])] },
    dormer: Array.isArray(spec.dormer) ? span(spec.dormer) : spec.dormer, inset: span(spec.inset), timber: spec.timber && [list(spec.timber[0])!, spec.timber[1]],
    sideGarage: spec.sideGarage && (spec.sideGarage[0] === 'left' ? a < -0.99 : b > 0.99) ? spec.sideGarage : undefined, overhang: spec.overhang && (() => {
      const [out, p = -1, q = 1] = spec.overhang;
      return q > a + 0.02 && p < b - 0.02 ? [out, Math.max(-1, to(p)), Math.min(1, to(q))] as [number, number, number] : undefined;
    })(),
    skylights: spec.skylights?.filter((e) => typeof e[0] === 'string' || has(e[0])).map((e) => (typeof e[0] === 'string' ? e : ([to(e[0]), e[1]] as [number, number]))),
    corner: spec.corner && (spec.corner[0] === 'left' ? a < -0.99 : b > 0.99) ? spec.corner : undefined, sideFence: undefined,
    sideBays: spec.sideBays?.filter((e) => (e[0] === 'left' ? a < -0.99 : b > 0.99)), deckRows: spec.deckRows?.map((r) => r && row(r)), cellar: spec.cellar && row(spec.cellar),
    fenceAt: fenced(spec)?.map(([p, q]): V2 => [p < -9 ? p : to(p), q > 9 ? q : to(q)]),
    panels: spec.panels?.filter((p) => p[1] > a && p[0] < b).map((p) => [Math.max(-1, to(p[0])), Math.min(1, to(p[1])), ...p.slice(2)] as Panel),
    gables: gables(spec.gables), porchGables: gables(spec.porchGables), sideRooms: spec.sideRooms?.filter((e) => (e[0] === 'left' ? a < -0.99 : b > 0.99)),
  };
}

/** A lower part of a house as a small house, which looks like the rest of it in everything that the part does not say. */
function partSpec(house: HouseSpec, part: HousePart): HouseSpec {
  const { span, back: _, ...own } = part;
  const level = Math.abs((own.raise ?? 0.1) - house.raise) < 0.7;
  return share({
    ...house, type: house.type === 'hip' ? 'hip' : 'side', floors: 1, raise: 0.1, base: 'wall', front: level ? house.front : undefined,
    lower: undefined, foyer: undefined, attic: undefined, dormer: undefined, dormers: undefined, solar: undefined, size: undefined, back: undefined, wing: undefined,
    roofDormers: undefined, tower: undefined, overhang: undefined, ramp: undefined, clip: undefined,
    behind: undefined, above: undefined, ridge: undefined, saltbox: undefined, timber: undefined,
    sideDormers: undefined, skylights: undefined, frontGarage: undefined, shift: undefined, upStairs: undefined, topRoom: undefined,
    // Paint of its own goes without the brick or stone of the rest
    ...(own.wall ? { skin: undefined, facing: undefined, wall2: undefined } : {}), ...own,
  }, ...span);
}

/** What stands behind a house or on top of it, as a house without a door. */
function rearSpec(house: HouseSpec, rear: HousePart, top: boolean): HouseSpec {
  const { span: _, back: __, ...own } = rear;
  const { wall, wall2, skin, base, trim, roof, fascia, frames, gableColor, shutters, pitch, type, floors, raise } = house;
  return {
    type: top ? 'flat' : type, floors: top ? 1 : floors + 1, raise, pitch, trim, roof, fascia, frames, shutters, wall: (top && wall2) || wall, skin: own.wall ? undefined : skin,
    ...(own.wall ? {} : { wall2: top ? undefined : wall2, gableColor }), front: top ? ['g@0 1@-.6 1@.6'] : undefined, ...own, base: top ? 'wall' : own.base ?? base, entry: 'none',
  };
}

/** The slopes of a dutch roof: how steep the upper one is, where it bends and how high, its ridge, and the wall and roof edge of the long dormer. */
const dutchRoof = (pitch: number | undefined, D: number, eave: number): { m: number; steep: number; bend: V2; top: number; wall: number; sill: number; lid: number } => {
  const [m, steep, wall, lid] = [pitch ?? Math.min(0.5, 2.1 / D), 1.8, D - 0.1, eave + 2.2];
  const top = lid + m * wall;
  const z = Math.max(0.3, (eave - 0.1 + steep * (D + 0.3) - top) / (steep - m));
  return { m, steep, bend: [z, top - m * z], top, wall, sill: eave - 0.1 + steep * (D + 0.3 - wall), lid };
};

/** Whether some of the panels on the front go on up into its gables. */
const upTo = ({ panels }: HouseSpec): boolean => !!panels?.some((p) => p[5] === 'gable');

/** Where a gable in line with `z` stands at a spot: as far back as the wall below, where that is only a step behind it. */
const flushAt = (wallAt: ((x: number) => number) | undefined, x: number, z: number): number => {
  const w = wallAt?.(x) ?? z;
  return w < z && w > z - 0.4 ? w : z;
};

/**
 * Place on the picture of the siding for a smooth wall: always the middle of the same board, and hardly moving along it. Without moving at all the shader
 * would have no direction for the bumps, and speckles in the sun.
 */
const smooth = (uv: number[]): number[] => uv.map((v, i) => (i % 2 ? 1 - 14 / 256 : 0.5 + v * 0.01));

/** Materials that hang over the level below on a raised ranch, where brick and stone stand flush with it. */
const hangs = (kind: Skin): boolean => kind === 'siding' || kind === 'stucco';

/** How high a roof is at some distance from the middle of the house, and the other way round. It goes from its edge up to the ridge. */
const roofLine = (line: V2[]): { y: (z: number) => number; z: (y: number) => number } => {
  const between = (v: number, i: 0 | 1): number => {
    const k = Math.max(1, line.findIndex((p) => (i ? p[1] >= v : p[0] <= v)));
    const [p, q] = [line[k - 1], line[k]];
    return p[1 - i] + (q[1 - i] - p[1 - i]) * Math.max(0, Math.min(1, (v - p[i]) / (q[i] - p[i])));
  };
  const last = line[line.length - 1];
  return { y: (z) => (z <= last[0] ? last[1] : between(z, 0)), z: (y) => (y >= last[1] ? last[0] : between(y, 1)) };
};

/** Side dormers whose wall is that of the house going up, on one side of it: from where to where. */
const flush = ({ sideDormers }: HouseSpec, s: number, D: number): V2[] =>
  (sideDormers === 'none' ? [] : sideDormers ?? []).flatMap(([side, from, to, kind, , , set]): V2[] =>
    side !== (s < 0 ? 'right' : 'left') && (set ?? (kind === 'gable' || kind === 'hip' || kind === 'flat' ? 1 : 0)) < 0.12 ? [[Math.max(0.1 - D, D - to), Math.min(D - 0.2, D - from)]] : []).sort((a, b) => a[0] - b[0]);

/** The same for dormers in front. */
const gapsIn = ({ roofDormers }: HouseSpec, W: number): V2[] =>
  (roofDormers ?? []).flatMap(([at, wide, , , , set]): V2[] => {
    const x = Math.max(wide / 2 - W, Math.min(W - wide / 2, at * W));
    return typeof set === 'number' && set < 0.08 ? [[x - wide / 2, x + wide / 2]] : [];
  });

/** Windows that are round or have a round top. */
const isRound = (letter: string | undefined): boolean => letter === 'o' || letter === 'r' || letter === 'h';

/** Roofs with the top floor inside them. */
const inRoof = (type: RoofType): boolean => type === 'gambrel' || type === 'mansard' || type === 'dutch';

/** Where the long dormers of a dutch roof begin and end. */
const dormerSpan = ({ dormer, roofDormers }: HouseSpec, W: number): V2 | null => {
  if (dormer === 'none' || roofDormers) return null;
  return Array.isArray(dormer) ? [Math.max(-W + 0.12, dormer[0] * W), Math.min(W - 0.12, dormer[1] * W)] : [-W + 0.42, W - 0.42];
};

/**
 * A gable or side roof whose two slopes differ. `u` counts across the ridge, to the right or to the front: half the width, where the ridge is and how
 * high, and the height of the edge on each side.
 */
const unevenRoof = ({ type, pitch, ridge, saltbox }: HouseSpec, W: number, D: number, eave: number): { H: number; at: number; top: number; low: -1 | 0 | 1; edge: (s: number) => number } | null => {
  if ((type !== 'gable' && type !== 'side') || (ridge === undefined && !saltbox)) return null;
  const [H, p] = type === 'side' ? [D, pitch ?? 0.6] : [W, pitch ?? 0.72];
  const [side, by] = saltbox && (saltbox[0] === 'back') === (type === 'side') ? saltbox : [undefined, 0];
  const s = side === 'right' ? 1 : -1;
  // As steep on both sides unless the place of the ridge is given, which then is as high as one in the middle
  const at = ridge === undefined ? Math.max(-0.75 * H, Math.min(0.75 * H, (-s * by) / (2 * p))) : ridge * H;
  const top = Math.max(eave - by + 0.4, eave + 0.4, eave + p * (ridge === undefined ? H + s * at : H));
  return { H, at, top, low: by > 0 ? s : 0, edge: (e) => (e === s ? eave - by : eave) };
};

/** What a part needs to know of the house it is built onto: the side that one is on (0 is in front or below), its roof edge above sea level and pitch, how far this part stands in front of it, and behind the outline. */
interface Join {
  side: -1 | 0 | 1;
  /** Height of the lowest floor above sea level, for what stands behind the house or, with `on`, on top of it. */
  level?: number;
  on?: boolean;
  eave: number;
  pitch: number;
  ahead: number;
  behind: number;
  /** Where the outline of the whole house on the map ends to the left and to the right of its middle. */
  rim?: V2;
  /** Height of the roof edge and of the ridge of that house above sea level, where nothing of its roof slopes down to this part. */
  walls: number;
  peak: number;
}

/** Something a driveway leads to: left edge, right edge, and how far back it goes. */
type Bay = [number, number, number];

/** What the rest of a house has to know about a part of it: height of the roof above sea level, where the steps end if the front door is in it, and what needs a driveway or a walk. */
interface Built {
  top: number;
  openZ: number | null;
  doorX: number;
  bays: Bay[];
  /** Where more walks begin, for other doors. */
  walks: Walk[];
  /** How far out it stands, for the shrubs in front of it: from where to where, and the depth. */
  edges: Bay[];
}

/** A sloping plane over the plan of a house: height over its middle, how steep, and which way is down. */
type Slope = { y: number; m: number; down: V2 };
const high = ({ y, m, down }: Slope, x: number, z: number): number => y - m * (x * down[0] + z * down[1]);
/** How far below a slope something is. */
const beneath = (s: Slope): ((q: V3) => number) => (q) => high(s, q[0], q[2]) - q[1];

/** What is left of an outline where `keep` is not below 0. */
const clip = (plan: V2[], keep: (x: number, z: number) => number): V2[] =>
  plan.flatMap((p, i) => {
    const q = plan[(i + 1) % plan.length];
    const [a, b] = [keep(...p), keep(...q)];
    const cut: V2 = [p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)];
    return [...(a >= 0 ? [p] : []), ...(a * b < 0 ? [cut] : [])];
  });

/** Whether what a porch stands on is lattice or boards with gaps, which one looks through. */
const isOpen = (base: string | undefined): boolean => /^(lattice|slats|boards)\b/.test(base ?? '');

/** Whether the lowest porch or deck stands on a wall instead of posts and lattice. */
const onWall = ({ deckBase }: HouseSpec): boolean => !!deckBase && deckBase !== 'posts' && !isOpen(deckBase);

/** Half the width of a bay: about a third of the front, as on the real houses. */
const bayHalf = (W: number): number => Math.max(1.3, Math.min(1.85, W * 0.36));

export interface HouseSite {
  /** Distance from the curb at a point; the sidewalk takes up the first 2 m or so. */
  curb: (x: number, z: number) => number;
  blocked: (x: number, z: number, radius: number) => boolean;
  /** Distance from the pavement itself, whatever the sidewalk. */
  street: (x: number, z: number) => number;
}

export interface Frame {
  cx: number;
  cz: number;
  /** Direction the front faces, then the direction to the right as seen from the street. */
  nx: number;
  nz: number;
  rx: number;
  rz: number;
  halfW: number;
  halfD: number;
}

export function houseFrame(b: BuildingData): Frame | null {
  if (!b.ob) return null;
  const [cx, cz, ux, uz, hl, hw] = b.ob;
  const vx = -uz;
  const vz = ux;
  const fx = b.f !== undefined ? Math.sin(b.f) : vx;
  const fz = b.f !== undefined ? Math.cos(b.f) : vz;
  const u = ux * fx + uz * fz;
  const v = vx * fx + vz * fz;
  let nx: number;
  let nz: number;
  let halfD: number;
  let halfW: number;
  if (Math.abs(u) > Math.abs(v)) {
    const s = Math.sign(u) || 1;
    [nx, nz, halfD, halfW] = [ux * s, uz * s, hl, hw];
  } else {
    const s = Math.sign(v) || 1;
    [nx, nz, halfD, halfW] = [vx * s, vz * s, hw, hl];
  }
  // L-shaped outlines fill only part of their box. Trim the back so the volume stays honest
  let area = 0;
  for (let i = 0, j = b.p.length - 1; i < b.p.length; j = i++) area += b.p[j][0] * b.p[i][1] - b.p[i][0] * b.p[j][1];
  const fill = Math.min(1, Math.abs(area) / 2 / (4 * halfD * halfW));
  if (fill < 0.86) {
    const cut = halfD * (1 - Math.max(0.6, fill + 0.08));
    halfD -= cut;
    return { cx: cx + nx * cut, cz: cz + nz * cut, nx, nz, rx: nz, rz: -nx, halfW, halfD };
  }
  return { cx, cz, nx, nz, rx: nz, rz: -nx, halfW, halfD };
}

export class HouseBuilder {
  private f!: Frame;
  private y0 = 0;
  /** Corners of the last house built, just under its roof edge. */
  public corners: [number, number, number][] = [];
  /** Set while planning: driveway cars, shrubs, barrels and paving are noted down then, and only then. */
  public planning = false;
  /** Whether meters, air conditioners and other small things are left out, drawn along with the rest, or all that is drawn. */
  public extras: 'none' | 'with' | 'only' = 'none';
  /** Where streaks and stains go, when they are drawn. */
  public stains: Buf | null = null;
  /** New buildings, which show no wear yet. */
  public clean = false;
  /** How siding has aged on this building: a little brighter, darker or yellower than its color says. */
  public tint: Rgb = [1, 1, 1];
  private strength = 1;

  constructor(
    public readonly wall: Buf,
    public readonly brick: Buf,
    public readonly roof: Buf,
    public readonly detail: Buf
  ) {}

  /** Points the drawing helpers at one wall: x runs along it from its middle, z stands out from it. */
  public face(cx: number, cz: number, nx: number, nz: number, y0: number): void {
    this.f = { cx, cz, nx, nz, rx: nz, rz: -nx, halfW: 0, halfD: 0 };
    this.y0 = y0;
  }

  private at(p: V3): V3 {
    const f = this.f;
    return [f.cx + f.rx * p[0] + f.nx * p[2], this.y0 + p[1], f.cz + f.rz * p[0] + f.nz * p[2]];
  }

  /** Corners counterclockwise as seen from outside. */
  public quad(buf: Buf, a: V3, b: V3, c: V3, d: V3, uv: number[], color: Rgb): void {
    if (buf === this.plaster) [buf, uv, color] = [this.wall, smooth(uv), color.map((v) => v * 0.92) as Rgb];
    if (buf.off) return;
    if (this.cutters.length) return this.cut(buf, [a, b, c, d], uv, color);
    const [A, B, C, D] = [this.at(a), this.at(b), this.at(c), this.at(d)];
    const e1 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const e2 = [D[0] - B[0], D[1] - B[1], D[2] - B[2]];
    let n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-6) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const i = buf.positions.length / 3;
    const t = buf === this.wall ? this.tint : null;
    for (const p of [A, B, C, D]) {
      buf.positions.push(p[0], p[1], p[2]);
      buf.normals.push(n[0], n[1], n[2]);
      if (t) buf.colors.push(color[0] * t[0], color[1] * t[1], color[2] * t[2]);
      else buf.colors.push(color[0], color[1], color[2]);
      buf.fourth?.push(buf === this.stains ? this.strength : this.clean ? 1 : Math.max(0, Math.min(0.996, (p[1] - getTerrainHeight(p[0], p[2])) / WEAR_TALL)));
    }
    for (const at of uv) buf.uvs.push(at);
    buf.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** What is cut off while walls are drawn, less than 0 there: above the lower slope of a roof with unequal sides, or in front of a cut corner. */
  private cutters: ((q: V3) => number)[] = [];

  /** Draws what is left of a shape. */
  private cut(buf: Buf, p: V3[], uv: number[], color: Rgb): void {
    const { cutters } = this;
    let left = p.map((a, i): number[] => [...a, uv[i * 2], uv[i * 2 + 1]]);
    for (const keep of cutters) {
      const next: number[][] = [];
      left.forEach((e, i) => {
        const f = left[(i + 1) % left.length];
        const [g, h] = [e, f].map((q) => keep(q as unknown as V3));
        if (g >= 0) next.push(e);
        if (g * h < 0) next.push(e.map((v, k) => v + ((f[k] - v) * g) / (g - h)));
      });
      left = next;
    }
    this.cutters = [];
    const at = (k: number): V3 => left[k].slice(0, 3) as V3;
    for (let i = 1; i + 1 < left.length; i += 2) {
      const four = [0, i, i + 1, Math.min(i + 2, left.length - 1)];
      this.quad(buf, at(four[0]), at(four[1]), at(four[2]), at(four[3]), four.flatMap((k) => left[k].slice(3)), color);
    }
    this.cutters = cutters;
  }

  public cell(c: Cell, flipU = false): number[] {
    const k = CELLS[c];
    // Plain surfaces can use a wide margin, so neighboring cells never bleed into them
    const pad = (c === 'solid' || c === 'concrete' || c === 'asphalt' || c === 'hedge' ? 26 : 3) / CELL;
    let u0 = ((k % COLS) + pad) / COLS;
    let u1 = ((k % COLS) + 1 - pad) / COLS;
    const v0 = 1 - (Math.floor(k / COLS) + 1 - pad) / ROWS;
    const v1 = 1 - (Math.floor(k / COLS) + pad) / ROWS;
    if (flipU) [u0, u1] = [u1, u0];
    return [u0, v0, u1, v0, u1, v1, u0, v1];
  }

  public panel(c: Cell, a: V3, b: V3, d: V3, e: V3, color: Rgb, flip = false): void {
    if (this.detail.off) return;
    const pane = c.startsWith('win') || (this.frames !== null && c === 'slider');
    if (pane) color = this.frames ?? color;
    if (pane && Math.max(...color) < 0.42) {
      // Dark trim: a painted frame around ordinary glass, so the color does not tint the panes
      this.quad(this.detail, a, b, d, e, this.cell('solid'), color);
      const [u, v]: V3[] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [e[0] - a[0], e[1] - a[1], e[2] - a[2]]];
      const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      const at = (s: number, t: number): V3 => [0, 1, 2].map((i) => a[i] + u[i] * s + v[i] * t + (n[i] / l) * 0.012) as V3;
      this.quad(this.detail, at(0.1, 0.07), at(0.9, 0.07), at(0.9, 0.93), at(0.1, 0.93), this.cell(c, flip), [0.62, 0.62, 0.6]);
      return;
    }
    this.quad(this.detail, a, b, d, e, this.cell(c, flip), color);
  }

  /** Box from min to max corner. `skip` leaves out hidden faces: any of l r f k t b. */
  public box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Rgb, skip = '', c: Cell = 'solid'): void {
    if (this.detail.off) return;
    const q = (s: string, a: V3, b: V3, d: V3, e: V3): void => {
      if (!skip.includes(s)) this.panel(c, a, b, d, e, color);
    };
    q('f', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    q('k', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    q('r', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    q('l', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    q('t', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    q('b', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }

  /** Color of the roof edges, where they have one of their own. */
  private fascia: Rgb | null = null;

  /** Color of the window frames, where they have one of their own. */
  private frames: Rgb | null = null;

  /** The windows of the front that have it, where not all windows do. */
  private framesOn: { list: string; color: Rgb } | null = null;

  /** The end of the porch that a ramp leaves. */
  private rampEnd: -1 | 0 | 1 = 0;

  /** How far the roofs of porches go on behind the wall. */
  private tuck = 0;

  /**
   * The end at which a porch goes on around the corner of the house: where its roof ends there at the edge and at the wall (null where the two have no
   * roof in common), and whether this is the porch in front, which has no rail there.
   */
  private turn: { s: -1 | 1; roof: V2 | null; front: boolean } | null = null;

  /** How high the ground is that the lattice below a porch stands on. */
  private soil = 0;

  /** Stands for smooth walls, which are drawn along with the siding. */
  private readonly plaster: Buf = newBuf();

  /** Where the walls of a house are drawn. */
  private bodyOf({ skin }: HouseSpec): Buf {
    return skin === 'brick' ? this.brick : skin === 'stucco' ? this.plaster : this.wall;
  }

  /** Draws brick walls as smooth stucco instead. */
  public stucco = false;

  /** Upright siding from one ground point to the next, left to right as seen from outside. */
  public side(buf: Buf, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, color: Rgb): void {
    if (y1 - y0 < 0.02) return;
    if (this.stucco && buf === this.brick) {
      const [n, m] = [Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 3)), Math.max(1, Math.round((y1 - y0) / 3))];
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
        const at = (u: number, v: number): V3 => [x0 + ((x1 - x0) * u) / n, y0 + ((y1 - y0) * v) / m, z0 + ((z1 - z0) * u) / n];
        this.panel('concrete', at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), color);
      }
      return;
    }
    if (buf.off) return;
    const t = buf === this.brick ? BRICK_TILE : CLAP_TILE;
    const L = Math.hypot(x1 - x0, z1 - z0) / t;
    this.quad(buf, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [0, y0 / t, L, y0 / t, L, y1 / t, 0, y1 / t], color);
  }

  /** Upright wall like side(), in one of the materials a front can have. */
  private skin(kind: Skin, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, color: Rgb): void {
    if (kind !== 'stone') return this.side(kind === 'brick' ? this.brick : kind === 'stucco' ? this.plaster : this.wall, x0, z0, x1, z1, y0, y1, color);
    if (y1 <= y0) return;
    const [n, m] = [Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.5)), Math.max(1, Math.round((y1 - y0) / 1.5))];
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const at = (u: number, v: number): V3 => [x0 + ((x1 - x0) * u) / n, y0 + ((y1 - y0) * v) / m, z0 + ((z1 - z0) * u) / n];
      this.panel('block', at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), color);
    }
  }

  /** Front wall between two heights: brick or stone as far up as `facing` says, siding above it. */
  private frontSide(spec: HouseSpec, buf: Buf, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, raise: number, color: Rgb): void {
    if (!spec.facing) return this.side(buf, x0, z0, x1, z1, y0, y1, color);
    const [kind, tone, floors = 9] = spec.facing;
    const top = Math.max(y0, Math.min(y1, raise + floors * FLOOR + 0.1));
    this.skin(kind, x0, z0, x1, z1, y0, top, rgb(tone));
    this.side(buf, x0, z0, x1, z1, top, y1, color);
  }

  /** The heights a panel reaches from and to. */
  private reachOf([, , , , from = 0, to = 9]: Panel, raise: number): V2 {
    return [from < 0 ? -99 : from > 0 ? raise + from * FLOOR + 0.1 : raise, to === 'gable' ? 99 : to > 0 ? raise + to * FLOOR + 0.1 : raise];
  }

  /** An upright piece of wall toward the front, its corners counterclockwise from left to right and up, in one of the materials. */
  private sheet(kind: Skin, plan: V2[], z: number, color: Rgb): void {
    const cells: [V2[], number, number][] = [];
    if (kind === 'stone') {
      const [x0, y0] = [Math.min(...plan.map((p) => p[0])), Math.min(...plan.map((p) => p[1]))];
      for (let x = x0; x < Math.max(...plan.map((p) => p[0])); x += 1.5) for (let y = y0; y < Math.max(...plan.map((p) => p[1])); y += 1.5) {
        cells.push([[(q: V2) => q[0] - x, (q: V2) => x + 1.5 - q[0], (q: V2) => q[1] - y, (q: V2) => y + 1.5 - q[1]].reduce((left, keep) => clip(left, (u, v) => keep([u, v])), plan), x, y]);
      }
    } else cells.push([plan, 0, 0]);
    const t = kind === 'brick' ? BRICK_TILE : CLAP_TILE;
    const [u0, v0, u1, , , v1] = this.cell('block');
    for (const [p, x, y] of cells) for (let i = 1; i + 1 < p.length; i += 2) {
      const four = [p[0], p[i], p[i + 1], p[i + 2] ?? p[i + 1]];
      const [a, b, c, d] = four.map((q): V3 => [q[0], q[1], z]);
      const uv = four.flatMap((q) => (kind === 'stone' ? [u0 + ((u1 - u0) * (q[0] - x)) / 1.5, v0 + ((v1 - v0) * (q[1] - y)) / 1.5] : [q[0] / t, q[1] / t]));
      this.quad(kind === 'stone' ? this.detail : kind === 'brick' ? this.brick : kind === 'stucco' ? this.plaster : this.wall, a, b, c, d, uv, color);
    }
  }

  /**
   * A gable toward the front with those panels on it that go on up to the roof, the last one first, and the rest of it like the wall of the house.
   * `wallAt` tells where the wall below stands: brick a little behind the siding on raised ranches.
   */
  private gableOn(spec: HouseSpec, buf: Buf, z: number, outline: V2[], raise: number, wall: Rgb, trim: Rgb, wallAt?: (x: number) => number): void {
    let left = [outline];
    const on = (x: number): number => flushAt(wallAt, x, z);
    const middle = (p: V2[]): number => (Math.min(...p.map((q) => q[0])) + Math.max(...p.map((q) => q[0]))) / 2;
    const area = (p: V2[]): number => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) / 2;
    const { fore } = spec;
    // Those in a part that stands forward with a gable of its own are only in that one
    const ahead = fore && typeof fore[3] === 'number' && fore[4] === undefined && z < this.f.halfD + 0.01 ? fore : null;
    for (const p of [...(spec.panels ?? [])].reverse()) {
      if (p[5] !== 'gable' || (ahead && p[0] > ahead[0] - 0.02 && p[1] < ahead[1] + 0.02)) continue;
      const [a, b, low] = [p[0] * this.f.halfW, p[1] * this.f.halfW, this.reachOf(p, raise)[0]];
      left = left.flatMap((piece) => {
        const rest: V2[][] = [];
        for (const keep of [(x: number): number => x - a, (x: number): number => b - x, (_: number, y: number): number => y - low]) {
          rest.push(clip(piece, (x, y) => -keep(x, y)));
          piece = clip(piece, keep);
        }
        if (piece.length > 2 && area(piece) > 0.01) {
          const own = on(middle(piece));
          this.sheet(p[2], piece, own, rgb(p[3]));
          // A board where siding ends beside brick or stone, and its edge where it stands in front of that
          if (p[2] === 'siding') for (const [x, s] of [[a, 1], [b, -1]]) {
            const ys = piece.filter((q) => Math.abs(q[0] - x) < 0.01).map((q) => q[1]);
            const [y0, y1] = [Math.min(...ys), Math.max(...ys) - 0.03];
            if (ys.length < 2 || y1 - y0 < 0.05 || outline.some((q) => Math.abs(q[0] - x) < 0.1 && q[1] < outline[0][1] + 0.1)) continue;
            this.hung('f', x + s * 0.05, y0, 0.1, y1 - y0, 'solid', trim, 0.025, own);
            const beside = on(x - s * 0.1);
            if (beside < own - 0.01) this.panel('solid', [x, y0, s > 0 ? beside : own], [x, y0, s > 0 ? own : beside], [x, y1, s > 0 ? own : beside], [x, y1, s > 0 ? beside : own], trim);
          }
        }
        return rest.filter((q) => q.length > 2 && area(q) > 0.01);
      });
    }
    for (const p of left) this.sheet(buf === this.brick ? 'brick' : buf === this.plaster ? 'stucco' : 'siding', p, on(middle(p)), wall);
  }

  /** A window high up in a gable: round, half round, or with a half round on top of it, else a plain one `h` high. */
  private paneAt(kind: string, x: number, y: number, z: number, h: number, trim: Rgb): void {
    const pane = WINDOWS[kind];
    if (!pane) return;
    if (kind !== 'v') trim = this.frames ?? trim;
    if (kind === 'o') return this.fan(x, y + 0.4, z, 0.4, 0.4, trim, true);
    if (kind === 'h') return this.lunette(x, y + 0.1, z, Math.min(pane[1] / 2, h + 0.1), trim);
    const tall = kind === 'r' ? Math.max(0.3, Math.min(h, pane[2]) - 0.3) : Math.min(h, pane[2]);
    this.hung('f', x, y, pane[1], tall, pane[0], trim, 0.05, z);
    if (kind === 'r') this.fan(x, y + tall, z, pane[1] / 2, Math.min(pane[1] / 2, Math.max(0.3, h - tall)), trim);
  }

  /** A half-round window with a sill. */
  private lunette(x: number, y: number, z: number, r: number, trim: Rgb): void {
    this.fan(x, y, z, r, r, trim);
    this.box(x - r - 0.05, y - 0.07, z, x + r + 0.05, y, z + 0.08, trim, 'kb');
  }

  /** Paints a piece of the front with the panels on it, the last one first, and leaves the rest of it to `plain`. */
  private paneled(panels: Panel[] | undefined, x0: number, x1: number, z: number, y0: number, y1: number, raise: number, plain: (x0: number, x1: number, y0: number, y1: number) => void): void {
    let left = [[x0, x1, y0, y1]];
    for (const p of [...(panels ?? [])].reverse()) {
      const { halfW: W } = this.f;
      const [low, top] = this.reachOf(p, raise);
      left = left.flatMap(([a, b, c, d]) => {
        const [u, v, g, h] = [Math.max(a, p[0] * W), Math.min(b, p[1] * W), Math.max(c, low), Math.min(d, top)];
        if (v - u < 0.02 || h - g < 0.02) return [[a, b, c, d]];
        this.skin(p[2], u, z, v, z, g, h, rgb(p[3]));
        return [[a, u, c, d], [v, b, c, d], [u, v, c, g], [u, v, h, d]].filter((e) => e[1] - e[0] > 0.02 && e[3] - e[2] > 0.02);
      });
    }
    for (const [a, b, c, d] of left) plain(a, b, c, d);
  }

  /** What the front is made of at a spot. */
  private skinAt(spec: HouseSpec, x: number, y: number, raise: number): [Skin, string] {
    const on = [...(spec.panels ?? [])].reverse().find((p) => {
      const [low, top] = this.reachOf(p, raise);
      return x > p[0] * this.f.halfW && x < p[1] * this.f.halfW && y > low && y < top;
    });
    if (on) return [on[2], on[3]];
    const [kind, tone, floors = 9] = spec.facing ?? [];
    if (kind && tone && y < raise + floors * FLOOR + 0.1) return [kind, tone];
    return [spec.skin === 'brick' || spec.skin === 'stucco' ? spec.skin : 'siding', (y > raise + FLOOR + 0.1 && spec.wall2) || spec.wall];
  }

  /** A flat-bottomed slice of gable wall: width at the bottom and top, at depth z. */
  private slice(buf: Buf, z: number, w0: number, y0: number, w1: number, y1: number, color: Rgb, alongX = false, x = 0): void {
    const t = buf === this.brick ? BRICK_TILE : CLAP_TILE;
    const s = z >= 0 ? 1 : -1;
    const p = (w: number, y: number): V3 => (alongX ? [z, y, x - w * s] : [x + w * s, y, z]);
    this.quad(buf, p(-w0, y0), p(w0, y0), p(w1, y1), p(-w1, y1), [-w0 / t, y0 / t, w0 / t, y0 / t, w1 / t, y1 / t, -w1 / t, y1 / t], color);
  }

  /** A sloping roof plane with a visible edge. a-b is the lower edge, c-d the upper. */
  public plane(a: V3, b: V3, c: V3, d: V3, roof: Rgb, trim: Rgb, thick = 0.17): void {
    if (this.roof.off && this.detail.off) return;
    trim = this.fascia ?? trim;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const H = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    this.quad(this.roof, a, b, c, d, [0, 0, L / 2.2, 0, L / 2.2, H / 2.2, 0, H / 2.2], roof);
    const dn = (p: V3): V3 => [p[0], p[1] - thick, p[2]];
    this.panel('solid', dn(a), dn(b), b, a, trim);
    this.panel('solid', dn(b), dn(c), c, b, trim);
    this.panel('solid', dn(d), dn(a), a, d, trim);
    this.panel('solid', dn(b), dn(a), dn(d), dn(c), [trim[0] * 0.8, trim[1] * 0.8, trim[2] * 0.8]);
  }

  /** A slope of a roof over any outline (counterclockwise from above, front at the bottom), with a board along the edges that `edge` picks. */
  private slope(plan: V2[], s: Slope, roof: Rgb, trim: Rgb, edge: (x: number, z: number) => boolean, thick = 0.2): void {
    trim = this.fascia ?? trim;
    const [gx, gz] = s.down;
    const long = Math.hypot(1, s.m) / 2.2;
    const at = ([x, z]: V2, drop = 0): V3 => [x, high(s, x, z) - drop, z];
    const uv = ([x, z]: V2): V2 => [(x * gz - z * gx) / 2.2, -(x * gx + z * gz) * long];
    const under = trim.map((v) => v * 0.8) as Rgb;
    for (let i = 1; i + 1 < plan.length; i += 2) {
      const [a, b, c, d] = [plan[0], plan[i], plan[i + 1], plan[i + 2] ?? plan[i + 1]];
      this.quad(this.roof, at(a), at(b), at(c), at(d), [...uv(a), ...uv(b), ...uv(c), ...uv(d)], roof);
      this.panel('solid', at(b, thick), at(a, thick), at(d, thick), at(c, thick), under);
    }
    plan.forEach((a, i) => {
      const b = plan[(i + 1) % plan.length];
      if (edge(...a) && edge(...b) && edge((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) this.panel('solid', at(a, thick), at(b, thick), at(b), at(a), trim);
    });
  }

  /**
   * A gable roof toward the front whose tip ends in a small slope: half its width, height of its edges and its ridge, where it ends in front and,
   * by height, behind, and the share of its height that the slope takes. With `both` it is the same at the back.
   */
  private clipped(x: number, half: number, low: number, top: number, front: number, back: (y: number) => number, share: number, roof: Rgb, trim: Rgb, thick: number, both = false): void {
    const [m, w] = [(top - low) / half, half * share];
    const [deep, y] = [Math.min(w, (front - back(top)) * 0.75), top - w * m];
    const edge = (px: number, pz: number): boolean => Math.abs(px - x) > half - 0.01 || Math.abs(pz) > front - 0.01;
    for (const s of [-1, 1]) {
      const plan: V2[] = [[x + s * half, both ? -front : back(low)], [x + s * half, front], [x + s * w, front], [x, front - deep], ...(both ? [[x, deep - front], [x + s * w, -front]] as V2[] : [[x, back(top)]] as V2[])];
      this.slope(s < 0 ? plan : plan.reverse(), { y: top + m * s * x, m, down: [s, 0] }, roof, trim, edge, thick);
    }
    const k = (w * m) / deep;
    for (const e of both ? [1, -1] : [1]) this.slope([[x - e * w, e * front], [x + e * w, e * front], [x, e * (front - deep)]], { y: y + k * front, m: k, down: [0, e] }, roof, trim, (_, pz) => Math.abs(pz) > front - 0.01, thick);
  }

  /** A point on one of the walls: `u` along it, `s` further to the right as seen from outside, `out` in front of it. */
  private on(face: Face, u: number, s: number, y: number, out: number, z0?: number): V3 {
    const { halfW: W, halfD: D } = this.f;
    return face === 'f' ? [u + s, y, (z0 ?? D) + out] : face === 'k' ? [u - s, y, -D - out] : face === 'r' ? [W + out, y, u - s] : [-W - out, y, u + s];
  }

  public hung(face: Face, u: number, y: number, w: number, h: number, c: Cell, color: Rgb, out = 0.045, z0?: number): void {
    if (this.extras !== 'none' && (c === 'win' || c === 'winBlind' || c === 'winDark' || c === 'winPair' || c === 'winPicture')) windowThings(this, face, u, y, w, h, this.at(this.on(face, u, 0, y, 0, z0)), z0);
    if (this.detail.off) return;
    const p = (s: number, yy: number): V3 => this.on(face, u, s, yy, out, z0);
    this.panel(c, p(-w / 2, y), p(w / 2, y), p(w / 2, y + h), p(-w / 2, y + h), color);
  }

  /** A box standing out from one of the walls, with a picture on its front. */
  public stand(face: Face, u: number, y: number, w: number, h: number, deep: number, color: Rgb, front: Cell = 'solid', z0?: number): void {
    const [a, b] = [this.on(face, u, -w / 2, y, 0, z0), this.on(face, u, w / 2, y + h, deep, z0)];
    const hidden = { f: 'k', k: 'f', r: 'l', l: 'r' }[face] + (front === 'solid' ? '' : face) + (h > w * 4 ? 'tb' : '');
    this.box(Math.min(a[0], b[0]), y, Math.min(a[2], b[2]), Math.max(a[0], b[0]), y + h, Math.max(a[2], b[2]), color, hidden);
    if (front !== 'solid') this.hung(face, u, y, w, h, front, color, deep, z0);
  }

  /** Small things that are only drawn near the player. */
  public little(draw: () => void): void {
    if (this.extras === 'none') return;
    const { off } = this.detail;
    this.detail.off = false;
    draw();
    this.detail.off = off;
  }

  /** What closes the space below a porch, two corners at its foot and two on top: lattice, or boards with gaps between them, lying ('slats') or standing. */
  private mesh(base: string | undefined, a: V3, b: V3, d: V3, e: V3, plain: Rgb): void {
    const [kind, tone] = isOpen(base) ? base!.split(' ') : [];
    const color = tone ? rgb(tone) : plain;
    if (kind !== 'slats' && kind !== 'boards') return this.panel('lattice', a, b, d, e, color);
    if (this.detail.off) return;
    // The boards of the picket fence between its rails
    const [u0, u1, v0, v1] = [(7 + 3 / CELL) / COLS, (8 - 3 / CELL) / COLS, 1 - (2 + 180 / CELL) / ROWS, 1 - (2 + 100 / CELL) / ROWS];
    this.quad(this.detail, a, b, d, e, kind === 'boards' ? [u0, v0, u1, v0, u1, v1, u0, v1] : [u0, v0, u0, v1, u1, v1, u1, v0], color);
  }

  /** Dirt running down a wall from height `top`, `h` long. */
  public stain(kind: Stain, face: Face, u: number, top: number, w: number, h: number, color: Rgb, strength: number, z0?: number): void {
    if (!this.stains || this.clean) return;
    this.strength = strength;
    const p = (s: number, y: number): V3 => this.on(face, u, s, y, 0.014, z0);
    this.quad(this.stains, p(-w / 2, top - h), p(w / 2, top - h), p(w / 2, top), p(-w / 2, top), stainUv(kind), color);
  }

  /** Turns a direction in the city into one to the right of and out from the front. */
  public fromWorld(x: number, z: number): [number, number] {
    const f = this.f;
    return [f.rx * x + f.rz * z, f.nx * x + f.nz * z];
  }

  /** A sloped awning from the left end of what it hangs over to the right, `y` high where it meets the wall. */
  public awning([, main, stripe]: NonNullable<HouseSpec['awnings']>, a: V2, b: V2, y: number, drop: number, out: number, hem = 0.14): void {
    if (this.detail.off) return;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    /** A point on it: along the wall, how far out, how far below its top, and how far above its own surface. */
    const p = (t: number, o: number, d: number, up = 0): V3 => [a[0] + (b[0] - a[0]) * t + nx * (o + up), y - d + up, a[1] + (b[1] - a[1]) * t + nz * (o + up)];
    const c = rgb(stripe ?? main);
    this.panel('solid', p(0, out, drop), p(1, out, drop), p(1, 0, 0), p(0, 0, 0), c);
    this.panel('solid', p(0, out, drop + hem), p(1, out, drop + hem), p(1, out, drop), p(0, out, drop), c);
    for (const t of [0, 1]) this.panel('solid', p(t, 0, drop + hem * 0.6), p(t, out, drop + hem), p(t, out, drop), p(t, 0, 0), rgb(main));
    if (!stripe) return;
    // The stripes are what shows between the boards of the picket fence
    const [u0, u1, v0, v1] = [(7 + 3 / CELL) / COLS, (8 - 3 / CELL) / COLS, 1 - (2 + 180 / CELL) / ROWS, 1 - (2 + 100 / CELL) / ROWS];
    const n = Math.max(1, Math.round(L / 1.3));
    for (let i = 0; i < n; i++) for (const [d0, o1, d1] of [[drop, 0, 0], [drop + hem, out, drop]]) {
      this.quad(this.detail, p(i / n, out, d0, 0.02), p((i + 1) / n, out, d0, 0.02), p((i + 1) / n, o1, d1, 0.02), p(i / n, o1, d1, 0.02), [u0, v0, u1, v0, u1, v1, u0, v1], rgb(main));
    }
  }

  /** An awning over a door that is round like a barrel, from x0 to x1, its lower edge at height y. */
  private barrel([, main, stripe]: NonNullable<HouseSpec['awnings']>, x0: number, x1: number, y: number, z: number, out: number, lid = 99): void {
    if (this.detail.off) return;
    const [mid, w, h, n] = [(x0 + x1) / 2, (x1 - x0) / 2, Math.min(0.75, (x1 - x0) * 0.36, Math.max(0.3, lid - y)), 8];
    const at = (i: number, o: number): V3 => [mid - w * Math.cos((i * Math.PI) / n), y + h * Math.sin((i * Math.PI) / n), z + o];
    for (let i = 0; i < n; i++) this.panel('solid', at(i, out), at(i + 1, out), at(i + 1, 0), at(i, 0), rgb(i % 2 && stripe ? stripe : main));
    for (let i = 0; i < n; i += 2) this.panel('solid', [mid, y, z + out], at(i + 2, out), at(i + 1, out), at(i, out), rgb(main, 0.92));
    this.panel('solid', [x0, y - 0.14, z + out], [x1, y - 0.14, z + out], [x1, y, z + out], [x0, y, z + out], rgb(stripe ?? main));
    for (const x of [x0, x1]) this.panel('solid', [x, y - 0.08, z], [x, y - 0.14, z + out], [x, y, z + out], [x, y, z], rgb(main));
  }

  /** A pane of glass on the front without a frame of its own, with three bars across it as `grid`. One that is lying has them upright. */
  private glass(x0: number, x1: number, y0: number, y1: number, z: number, grid: boolean, trim: Rgb): void {
    if (this.detail.off) return;
    // What shows is a part of other pictures: one half of the small window, or the row of panes at the top of the garage door, turned for a pane that stands
    const [u0, u1, v0, v1] = grid ? [13, 244, 17, 55] : [26, 118, 28, 228];
    const cell = grid ? CELLS.garage : CELLS.winSmall;
    const at = (u: number, v: number): V2 => [((cell % COLS) + u / CELL) / COLS, 1 - (Math.floor(cell / COLS) + v / CELL) / ROWS];
    const uv = (grid && y1 - y0 > x1 - x0 ? [at(u1, v0), at(u1, v1), at(u0, v1), at(u0, v0)] : [at(u0, v1), at(u1, v1), at(u1, v0), at(u0, v0)]).flat();
    this.quad(this.detail, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], uv, grid && Math.max(...trim) > 0.42 ? trim : [0.8, 0.8, 0.8]);
  }

  /** Dark glass in a frame that is round at the top, or all around with `below`: its middle, half its width, and its height above that. */
  public fan(x: number, y: number, z: number, w: number, h: number, trim: Rgb, below = false): void {
    if (this.detail.off) return;
    const k = CELLS.winDark;
    const at = (i: number, r: number, out: number): V3 => [x - w * r * Math.cos((i * Math.PI) / 6), y + h * r * Math.sin((i * Math.PI) / 6), z + out];
    for (const [r, out] of [[1, 0.04], [0.82, 0.055]]) for (let i = 0; i < (below ? 12 : 6); i += 2) {
      const c: V3[] = [[x, y, z + out], at(i + 2, r, out), at(i + 1, r, out), at(i, r, out)];
      const uv = r === 1 ? this.cell('solid') : c.flatMap((p) => [((k % COLS) + 0.5 + ((p[0] - x) / w) * 0.36) / COLS, 1 - (Math.floor(k / COLS) + 0.3 - ((p[1] - y) / h) * 0.16) / ROWS]);
      this.quad(this.detail, c[0], c[1], c[2], c[3], uv, r === 1 ? trim : [0.8, 0.8, 0.8]);
    }
  }

  private windowsOn(row: string, floorY: number, wallAt: (x: number) => number, trim: Rgb, shutters: Rgb | null, span: number, spec: HouseSpec, floor: number, lid?: number): void {
    const some = this.framesOn;
    if (some) {
      // Those with frames of their own after the others
      const has = (t: string): boolean => names(some.list, floor, Number(t.slice(2)));
      const tokens = row.split(' ');
      this.framesOn = null;
      this.windowsOn(tokens.filter((t) => !has(t)).join(' '), floorY, wallAt, trim, shutters, span, spec, floor, lid);
      this.frames = some.color;
      this.windowsOn(tokens.filter(has).join(' '), floorY, wallAt, trim, shutters, span, spec, floor, lid);
      [this.frames, this.framesOn] = [null, some];
      return;
    }
    for (const token of row.split(' ')) {
      const m = /^(.)@(-?[\d.]+)$/.exec(token);
      if (!m) continue;
      const z = wallAt(Number(m[2]) * span);
      const frame = m[1] === 'v' ? trim : this.frames ?? trim;
      const shade = spec.awnings && names(spec.awnings[0], floor, Number(m[2])) ? spec.awnings : null;
      if (m[1] === 'B') {
        this.boxBay(Number(m[2]) * span, floorY + 0.75, z, trim);
        if (shade) this.awning(shade, [Number(m[2]) * span - 1.25, z], [Number(m[2]) * span + 1.25, z], floorY + 2.5, 0.5, 1.0);
        if (shutters && spec.shuttersOn?.split(' ').some((t) => t === 'bow' || (t.startsWith('bow@') && Math.abs(Number(t.slice(4)) - Number(m[2])) < 0.13))) {
          for (const s of [-1, 1]) {
            const x = Number(m[2]) * span + s * 1.36;
            if (Math.abs(x) < this.f.halfW - 0.2 && Math.abs(wallAt(x) - z) < 0.05) this.hung('f', x, floorY + 0.75, 0.34, 1.5, 'shutter', shutters, 0.04, z);
          }
        }
        continue;
      }
      const kind = WINDOWS[m[1]];
      if (!kind) continue;
      const [cell, w0, tall] = kind;
      const w = Math.min(w0, span * 1.7);
      const x = Math.max(-span + w / 2 + 0.12, Math.min(span - w / 2 - 0.12, Number(m[2]) * span));
      const y = 'svoh'.includes(m[1]) ? floorY + 1.2 : m[1] === 'g' ? floorY + 0.02 : floorY + 0.85;
      const h = lid === undefined ? tall : Math.min(tall, lid - y);
      if (m[1] === 'o') {
        this.fan(x, y + h / 2, z, w / 2, h / 2, frame, true);
        continue;
      }
      if (m[1] === 'h') {
        this.lunette(x, y, z, Math.min(w / 2, h), frame);
        continue;
      }
      this.hung('f', x, y, w, h, cell, trim, 0.05, z);
      if (m[1] === 'r') this.fan(x, y + h, z, w / 2, w / 2, frame);
      if (shade) this.awning(shade, [x - w / 2 - 0.14, z], [x + w / 2 + 0.14, z], y + h + (m[1] === 'r' ? w / 2 : 0) + 0.16, h > 1 ? 0.55 : 0.3, 0.62);
      if (m[1] !== 'v' && m[1] !== 'g') this.box(x - w / 2 - 0.05, y - 0.07, z, x + w / 2 + 0.05, y, z + 0.11, frame, 'kb');
      if (m[1] === 'a' && season() !== 'winter') this.box(x - 0.3, y + 0.02, z, x + 0.3, y + 0.42, z + 0.36, rgb('#d9d9d4'), 'k');
      if (shutters && 'bd12a3r'.includes(m[1]) && (!spec.shuttersOn || names(spec.shuttersOn, floor, Number(m[2])))) {
        this.hung('f', x - w / 2 - 0.2, y, 0.34, h, 'shutter', shutters, 0.04, z);
        this.hung('f', x + w / 2 + 0.2, y, 0.34, h, 'shutter', shutters, 0.04, z);
      }
    }
  }

  /** The projecting three-sided picture window seen all over Revere. */
  private boxBay(x: number, y: number, z: number, trim: Rgb): void {
    const [w, d, h] = [1.15, 0.5, 1.5];
    const seg: [V3, V3, Cell][] = [
      [[x - w, 0, z], [x - w * 0.62, 0, z + d], 'win'],
      [[x - w * 0.62, 0, z + d], [x + w * 0.62, 0, z + d], 'winPair'],
      [[x + w * 0.62, 0, z + d], [x + w, 0, z], 'win'],
    ];
    for (const [a, b, c] of seg) this.panel(c, [a[0], y, a[2]], [b[0], y, b[2]], [b[0], y + h, b[2]], [a[0], y + h, a[2]], trim);
    const under = rgb('#d6d6d2');
    this.panel('solid', [x - w * 0.5, y - 0.32, z], [x + w * 0.5, y - 0.32, z], [x + w * 0.62, y, z + d], [x - w * 0.62, y, z + d], under);
    this.panel('solid', [x - w * 0.62, y + h, z + d + 0.08], [x + w * 0.62, y + h, z + d + 0.08], [x + w * 0.5, y + h + 0.32, z], [x - w * 0.5, y + h + 0.32, z], rgb('#5d5a57'));
  }

  /** Full-height bay with angled sides. `under` is the gable above one that goes up to the eaves: how high it begins, and its pitch. */
  private tallBay(x: number, y0: number, y1: number, floors: number, floor0: number, spec: HouseSpec, wall: Rgb, trim: Rgb, roof: Rgb, gable: boolean, plinth: (x0: number, z0: number, x1: number, z1: number) => void, under?: [number, number], from = 0, D = this.f.halfD, half?: number): void {
    if (spec.bayColor) [spec, wall] = [{ ...spec, facing: undefined, skin: undefined, wall2: undefined }, rgb(spec.bayColor)];
    const W = this.f.halfW;
    const w = half ?? bayHalf(W);
    const d = 0.62 * w;
    // Near the edge of a gable it ends a little lower, at most as low as the big roof there, or the edge of its own roof would show beside the
    // slope of that one from the other side of the street: as high as the slope is behind it, seen from the corner of the lot
    if (under && !gable && !spec.turret) y1 -= Math.max(0, Math.min(0.3, 0.39 - (W - Math.abs(x) - w * 0.55 - d * 1.6) * under[1]));
    const buf = this.bodyOf(spec);
    const seg: [number, number, number, number][] = [
      [x - w, D, x - w * 0.55, D + d],
      [x - w * 0.55, D + d, x + w * 0.55, D + d],
      [x + w * 0.55, D + d, x + w, D],
    ];
    const upper = (spec.bayWall2 || from) && spec.wall2 ? rgb(spec.wall2) : wall;
    const split = upper === wall ? y1 : Math.min(y1, floor0 + FLOOR + 0.1);
    if (from) {
      y0 = floor0 + from * FLOOR - 0.05;
      this.panel('solid', [seg[0][0], y0, D], [seg[2][2], y0, D], [seg[1][2], y0, D + d], [seg[1][0], y0, D + d], trim.map((v) => v * 0.85) as Rgb);
    } else if (spec.bayFoot) {
      y0 = floor0 - 0.05;
      if (spec.bayFoot === 'base') for (const e of seg) plinth(...e);
      else this.panel('solid', [seg[0][0], y0, D], [seg[2][2], y0, D], [seg[1][2], y0, D + d], [seg[1][0], y0, D + d], trim);
    }
    seg.forEach(([ax, az, bx, bz], i) => {
      this.frontSide(spec, buf, ax, az, bx, bz, y0, split, floor0, wall);
      this.frontSide(spec, buf, ax, az, bx, bz, split, y1, floor0, upper);
      const L = Math.hypot(bx - ax, bz - az);
      const nx = (bz - az) / L;
      const nz = -(bx - ax) / L;
      for (let k = from; k < floors; k++) {
        const y = floor0 + k * FLOOR + 0.8;
        const ww = i === 1 ? Math.min(1.25, w * 0.78) : Math.min(0.84, w * 0.46);
        const p = (t: number, yy: number): V3 => [ax + (bx - ax) * t - nx * 0.05, yy, az + (bz - az) * t - nz * 0.05];
        const [t0, t1] = [0.5 - ww / 2 / L, 0.5 + ww / 2 / L];
        this.panel(k % 2 ? 'winBlind' : 'win', p(t0, y), p(t1, y), p(t1, y + 1.5), p(t0, y + 1.5), trim);
        if (spec.awnings && (names(spec.awnings[0], 'bay') || names(spec.awnings[0], k))) {
          const [a, b] = [p(t0 - 0.1 / L, y), p(t1 + 0.1 / L, y)];
          this.awning(spec.awnings, [a[0], a[2]], [b[0], b[2]], y + 1.66, 0.5, 0.52);
        }
      }
    });
    if (gable) {
      // Its front stands on the outer edge of the bay, and its roof runs back into the main one
      const [z, h, lean] = [D + d, 0.4, 0.95];
      const [e, back, peak] = [w + 0.26, Math.max(0, D - 3.4), y1 + h + w * lean];
      this.box(x - w - 0.1, y1 - 0.02, D, x + w + 0.1, y1 + 0.1, z + 0.12, trim, 'k');
      this.side(buf, x - w, z, x + w, z, y1, y1 + h, upper);
      for (const s of [-1, 1]) this.side(buf, x + s * w, s > 0 ? z : back, x + s * w, s > 0 ? back : z, y1, y1 + h, upper);
      const tip = tipOf(spec, 'bay');
      const [half, rise] = [w * tip, w * lean * (1 - tip)];
      if (tip) this.quad(buf, [x - w, y1 + h, z], [x + w, y1 + h, z], [x + half, y1 + h + rise, z], [x - half, y1 + h + rise, z], [0, 0, (2 * w) / CLAP_TILE, 0, (w + half) / CLAP_TILE, rise / CLAP_TILE, (w - half) / CLAP_TILE, rise / CLAP_TILE], upper);
      else this.quad(buf, [x - w, y1 + h, z], [x + w, y1 + h, z], [x, peak, z], [x, peak, z], [0, 0, (2 * w) / CLAP_TILE, 0, w / CLAP_TILE, (w * lean) / CLAP_TILE, w / CLAP_TILE, (w * lean) / CLAP_TILE], upper);
      this.hung('f', x, y1 + 0.32, 0.8, Math.min(1.05, h + rise - 0.42), 'win', trim, 0.05, z);
      const low = y1 + h - 0.26 * lean;
      if (tip) return this.clipped(x, e, low, peak + 0.05, z + 0.24, () => back, tip, roof, trim, 0.14);
      this.plane([x - e, low, back], [x - e, low, z + 0.24], [x, peak + 0.05, z + 0.24], [x, peak + 0.05, back], roof, trim, 0.14);
      this.plane([x + e, low, z + 0.24], [x + e, low, back], [x, peak + 0.05, back], [x, peak + 0.05, z + 0.24], roof, trim, 0.14);
      return;
    }
    // The bay's own little roof: level with the cornice on flat-roofed houses, pointed on towers, sloped otherwise
    const [ox, oz] = [0.24, 0.26];
    const edge: V3[] = [
      [x - w - ox, y1, D], [x - w * 0.55 - ox * 0.5, y1, D + d + oz], [x + w * 0.55 + ox * 0.5, y1, D + d + oz], [x + w + ox, y1, D],
    ];
    const flat = spec.type === 'flat' && !spec.turret;
    let peak = spec.turret ? 2.3 : 0.55;
    if (under && !spec.turret) peak = Math.min(peak, under[0] + (W - Math.abs(x) - (w + ox) * 0.6) * under[1] - y1);
    for (let i = 0; i < 3; i++) {
      const [p, q] = [edge[i], edge[i + 1]];
      if (flat) {
        this.plane([p[0], y1 + 0.34, p[2]], [q[0], y1 + 0.34, q[2]], [x, y1 + 0.36, D], [x, y1 + 0.36, D], roof, trim, 0.34);
      } else {
        const t = spec.turret ? 0 : 0.6;
        const [a, b] = [q, p].map((e): V3 => [x + (e[0] - x) * t, y1 + peak, spec.turret ? D + 0.2 : D]);
        this.plane([p[0], y1 + 0.06, p[2]], [q[0], y1 + 0.06, q[2]], a, b, roof, trim, 0.16);
      }
    }
  }

  /** Porches stacked in front of the house, one per floor, as on most Revere three-deckers. `gates` are the openings for the steps, each with half its width, and `end` the side they leave it on otherwise. Returns how far out they reach. */
  private porches(spec: HouseSpec, W: number, D: number, depth: number, raise: number, eave: number, wallFloors: number, gates: V2[], end: number, trim: Rgb, roof: Rgb, rail: Rgb, railCell: Cell, tread: Rgb, hangDoor: (x: number, y: number, z: number) => void): number {
    const [from, to, levels] = spec.decks!;
    const [x0, x1] = [Math.max(-W, from * W), Math.min(W, to * W)];
    const z = D + depth;
    const inside = D - this.tuck;
    const wood = spec.deckColor ? rgb(spec.deckColor) : trim;
    const n = Math.max(1, Math.min(levels, wallFloors));
    const posts = Math.max(2, Math.round((x1 - x0) / 2.1) + 1);
    const mid = (x0 + x1) / 2;
    const under = raise - 0.2;
    const bare = levels < 1;
    const boards = rgb(spec.deckWall ?? spec.wall2 ?? spec.wall);
    // One under the roof of the house has a foundation like it, and no rails where it is only a step up
    const { turn, soil } = this;
    /** Whether the porch goes on around the corner at this end, without a rail or lattice. */
    const goesOn = (s: number): boolean => turn !== null && turn.front && turn.s === s;
    if (spec.deckIn && !spec.deckBase) this.box(x0, -0.3, D, x1, under, z - 0.02, rgb(spec.base?.startsWith('#') ? spec.base : '#a9a69f'), 'kt', 'footing');
    else if (spec.deckBase === 'posts') {
      const m = Math.max(1, Math.round((x1 - x0) / 3));
      for (let i = 0; i <= m; i++) {
        const x = x0 + 0.1 + (i * (x1 - x0 - 0.2)) / m;
        this.box(x - 0.08, this.yardAt(x, z - 0.12) - 0.1, z - 0.2, x + 0.08, under, z - 0.04, wood, 'tb');
      }
    } else if (under > 0.25 && !onWall(spec)) {
      const m = Math.max(1, Math.round((x1 - x0) / 1.6));
      const lx = (i: number): number => x0 + ((x1 - x0) * i) / m;
      for (let i = 0; i < m; i++) this.mesh(spec.deckBase, [lx(i), soil, z - 0.03], [lx(i + 1), soil, z - 0.03], [lx(i + 1), under, z - 0.03], [lx(i), under, z - 0.03], wood);
      for (const [x, a, c] of [[x0, D, z], [x1, z, D]] as const) if (!goesOn(x === x0 ? -1 : 1) && !(spec.deckIn && Math.abs(x) < W - 0.02)) this.mesh(spec.deckBase, [x, soil, a], [x, soil, c], [x, under, c], [x, under, a], wood);
    }
    for (let k = 0; k < n; k++) {
      const y = raise + k * FLOOR;
      const last = k === n - 1;
      const lid = !last ? y + FLOOR - 0.2 : n === wallFloors ? eave : spec.deckIn ? y + FLOOR : y + 2.42;
      this.box(x0, y - 0.2, D, x1, y, z, k ? wood : tread, 'k');
      if (!bare && (!last || !spec.deckOpen || k === 0)) {
        for (let i = 0; i < posts; i++) {
          const x = x0 + 0.1 + (i * (x1 - x0 - 0.2)) / (posts - 1);
          const [style, paint] = ((k ? spec.upPosts : spec.deckPosts) ?? '').split(' ');
          if (style === 'iron') this.ironPost(x, y, z - 0.12, lid - 0.2, rgb(paint ?? '#26282b'));
          else if (k && spec.upPosts) this.box(x - 0.085, y, z - 0.2, x + 0.085, lid, z - 0.03, rgb(NAMED[style] ?? style), 'tb');
          else if (k === 0 && spec.deckPosts) {
            const [kind, tone] = spec.deckPosts.split(' ');
            const at = Math.max(x0 + 0.2, Math.min(x1 - 0.2, x));
            this.box(at - 0.2, y, z - 0.42, at + 0.2, lid, z - 0.02, rgb(tone ?? (kind === 'wood' ? WHITE : STEPS[kind])), 'tb', kind === 'brick' ? 'brick' : kind === 'stone' ? 'block' : kind === 'concrete' ? 'concrete' : 'solid');
          } else this.box(x - 0.085, y, z - 0.2, x + 0.085, lid, z - 0.03, wood, 'tb');
          if (i && names(spec.arches, 'porch')) this.arch(x - (x1 - x0 - 0.2) / (posts - 1) + 0.08, x - 0.08, lid - 0.22, z - 0.11, wood);
        }
        const [b0, b1] = turn?.front && turn.roof ? (turn.s < 0 ? [turn.roof[0] + 0.25, x1] : [x0, turn.roof[0] - 0.25]) : [x0, x1];
        this.box(b0, lid - 0.22, z - 0.21, b1, lid, z - 0.02, wood, 'tk');
        if (b1 - b0 > x1 - x0 && names(spec.arches, 'porch')) this.arch(b0 < x0 ? b0 + 0.18 : x1, b0 < x0 ? x0 : b1 - 0.18, lid - 0.22, z - 0.11, wood);
      }
      const fence = (a: V3, b: V3): void => {
        if (spec.deckIn && raise < 0.6 && k === 0) return;
        if (k === 0 && !bare && (spec.deckSolid === 'all' || spec.deckSolid === 'ground')) {
          // A low wall that goes on down over the edge of the floor, with a board on top
          const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
          if (L < 0.12) return;
          const c = rgb(spec.deckWall ?? spec.wall);
          const [ox, oz] = [(-(b[2] - a[2]) / L) * 0.1, ((b[0] - a[0]) / L) * 0.1];
          this.side(this.wall, a[0] + ox, a[2] + oz, b[0] + ox, b[2] + oz, y - 0.22, y + 0.9, c);
          this.side(this.wall, b[0], b[2], a[0], a[2], y, y + 0.9, c);
          this.box(Math.min(a[0], b[0]) - Math.abs(ox) * 1.3, y + 0.9, Math.min(a[2], b[2]) - Math.abs(oz) * 0.4, Math.max(a[0], b[0]) + Math.abs(ox) * 1.3, y + 0.96, Math.max(a[2], b[2]) + Math.abs(oz) * 1.3, wood);
        } else if (spec.deckSolid && spec.deckSolid !== 'ground' && (k > 0 || bare)) {
          const h = 0.95;
          const c = spec.deckWall ? boards : rgb(spec.wall);
          this.quad(this.wall, a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]], [0, 0, 1, 0, 1, 1, 0, 1], c);
          this.quad(this.wall, b, a, [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], [0, 0, 1, 0, 1, 1, 0, 1], c);
        } else if (k && spec.upRail) this.railing(a, b, ...railOf(spec.upRail), 0.88, bare);
        else this.railing(a, b, k ? wood : rail, k ? 'balusters' : railCell, 0.88, bare);
      };
      const zr = z - 0.12;
      const closed = !bare && (spec.deckRoom === 'ground' ? k === 0 : spec.deckRoom === 'top' ? last && k > 0 : !!spec.deckRoom && (k > 0 || spec.deckRoom === 'all'));
      if (closed) {
        const skin = boards;
        this.side(this.wall, x0, z, x1, z, y - 0.05, lid, skin);
        this.side(this.wall, x1, z, x1, D, y - 0.05, lid, skin);
        this.side(this.wall, x0, D, x0, z, y - 0.05, lid, skin);
        const row = spec.deckRows?.[k];
        const panes = Math.max(1, Math.round((x1 - x0 - 0.3) / 1.0));
        if (typeof row === 'string') {
          // Those that are given, and one in each side if there are any
          this.windowsOn(row.split(' ').filter((t) => t && Number(t.slice(2)) * W > x0 && Number(t.slice(2)) * W < x1).join(' '), y, () => z, trim, null, W, spec, k);
          if (row && z - D > 1.2) for (const s of [-1, 1]) {
            const [x, u] = [s < 0 ? x0 - 0.04 : x1 + 0.04, s * 0.42];
            this.panel('win', [x, y + 0.85, (D + z) / 2 + u], [x, y + 0.85, (D + z) / 2 - u], [x, y + 2.3, (D + z) / 2 - u], [x, y + 2.3, (D + z) / 2 + u], trim);
          }
        } else for (let i = 0; i < panes; i++) if (k > 0 || end || Math.abs(x0 + 0.15 + ((i + 0.5) * (x1 - x0 - 0.3)) / panes - gates[0][0]) > 1) this.hung('f', x0 + 0.15 + ((i + 0.5) * (x1 - x0 - 0.3)) / panes, y + 0.85, (x1 - x0 - 0.3) / panes - 0.08, 1.4, i % 2 ? 'winBlind' : 'win', trim, 0.04, z);
        for (const x of typeof row === 'string' ? [] : [x0 - 0.04, x1 + 0.04]) {
          const [near, far] = x < x0 ? [D + 0.35, z - 0.35] : [z - 0.35, D + 0.35];
          this.panel('win', [x, y + 0.85, near], [x, y + 0.85, far], [x, y + 2.25, far], [x, y + 2.25, near], trim);
        }
      } else if (k === 0) {
        let from = x0 + 0.1;
        if (!end) for (const [x, half] of gates) {
          fence([from, y, zr], [Math.max(x0 + 0.1, x - half), y, zr]);
          from = Math.min(x1 - 0.1, x + half);
        }
        fence([from, y, zr], [x1 - 0.1, y, zr]);
      } else {
        fence([x0 + 0.1, y, zr], [x1 - 0.1, y, zr]);
        // A door out to the porch, and a window when there is room beside it
        const wide = x1 - x0 > 2.9;
        hangDoor(wide ? mid + (x1 - x0) * 0.22 : mid, y, D);
        if (wide) this.hung('f', mid - (x1 - x0) * 0.2, y + 0.85, 0.92, 1.45, 'win', trim, 0.05, D);
        if (x1 - x0 > 6) this.hung('f', mid, y + 0.85, 0.92, 1.45, 'winBlind', trim, 0.05, D);
      }
      if (!closed) {
        // Open where steps go down sideways, along the front edge
        const back = zr - 1.1;
        if (!goesOn(-1)) fence([x0 + 0.1, y, D], [x0 + 0.1, y, k === 0 && (end < 0 || this.rampEnd < 0) ? back : zr]);
        if (!goesOn(1)) fence([x1 - 0.1, y, k === 0 && (end > 0 || this.rampEnd > 0) ? back : zr], [x1 - 0.1, y, D]);
      }
      if (!last || bare) continue;
      /** Ends of its roof on one side, at the edge and at the wall. */
      const tips = (s: -1 | 1, plain: number): V2 => (turn?.roof && turn.s === s ? turn.roof : [plain, plain]);
      if (spec.deckIn) this.panel('solid', [x0, lid - 0.02, D], [x1, lid - 0.02, D], [x1, lid - 0.02, z], [x0, lid - 0.02, z], trim.map((v) => v * 0.8) as Rgb);
      else if (spec.deckOpen) {
        if (n < wallFloors || spec.roofRail) {
          // Flat top used as a balcony by the floor above
          const top = y + 2.42;
          this.box(x0 - 0.12, top, D, x1 + 0.12, top + 0.2, z + 0.12, wood, 'k');
          const yy = top + 0.2;
          const [bars, cell]: [Rgb, Cell] = spec.roofRail ? railOf(spec.roofRail) : [wood, 'balusters'];
          this.railing([x0 + 0.05, yy, zr], [x1 - 0.05, yy, zr], bars, cell, 0.85);
          if (!goesOn(-1)) this.railing([x0 + 0.05, yy, D], [x0 + 0.05, yy, zr], bars, cell, 0.85, false);
          if (!goesOn(1)) this.railing([x1 - 0.05, yy, zr], [x1 - 0.05, yy, D], bars, cell, 0.85, false);
          hangDoor(mid, raise + n * FLOOR, D);
        }
      } else if (spec.deckGable) {
        const [h, front] = [(x1 - x0) / 2 + 0.25, z + 0.3];
        const [low, top] = [lid - 0.06, lid + Math.min(1.7, h * 0.55)];
        const t = h / CLAP_TILE;
        this.panel('solid', [x0, lid - 0.02, D], [x1, lid - 0.02, D], [x1, lid - 0.02, z], [x0, lid - 0.02, z], trim.map((v) => v * 0.8) as Rgb);
        const tip = tipOf(spec, 'deck');
        if (tip) {
          this.slice(this.wall, z - 0.04, h, lid, h * tip, lid + (top - lid) * (1 - tip), spec.deckGableColor ?? spec.gableColor ? rgb((spec.deckGableColor ?? spec.gableColor)!) : boards, false, mid);
          this.clipped(mid, h + 0.05, low, top + 0.05, front, () => inside, tip, roof, trim, 0.13);
          continue;
        }
        this.quad(this.wall, [mid - h, lid, z - 0.04], [mid + h, lid, z - 0.04], [mid, top, z - 0.04], [mid, top, z - 0.04], [-t, 0, t, 0, 0, (top - lid) / CLAP_TILE, 0, (top - lid) / CLAP_TILE], spec.deckGableColor ?? spec.gableColor ? rgb((spec.deckGableColor ?? spec.gableColor)!) : boards);
        this.plane([mid - h - 0.05, low, inside], [mid - h - 0.05, low, front], [mid, top + 0.05, front], [mid, top + 0.05, inside], roof, trim, 0.13);
        this.plane([mid + h + 0.05, low, front], [mid + h + 0.05, low, inside], [mid, top + 0.05, inside], [mid, top + 0.05, front], roof, trim, 0.13);
      } else if (n === wallFloors && spec.type === 'flat') {
        const [[a, d], [b, c]] = [tips(-1, x0 - 0.3), tips(1, x1 + 0.3)];
        this.plane([a, eave + 0.33, z + 0.3], [b, eave + 0.33, z + 0.3], [c, eave + 0.36, D], [d, eave + 0.36, D], roof, trim, 0.33);
      } else {
        const rise = n === wallFloors ? 0.5 : 0.45;
        const [[a, d], [b, c]] = [tips(-1, x0 - 0.25), tips(1, x1 + 0.25)];
        this.plane([a, lid, z + 0.25], [b, lid, z + 0.25], [c, lid + rise, D], [d, lid + rise, D], roof, trim, 0.17);
        // Small gables on its edge, mostly over the steps
        for (const [at, half, color, pitch, , pane] of [...((spec.type !== 'side' && spec.type !== 'hip' && spec.gables) || []), ...(spec.porchGables ?? [])]) {
          const [x, h] = [at * W, half * W];
          if (pane && WINDOWS[pane]) this.paneAt(pane, x, lid + 0.06 + h * 0.1, z + 0.2, h * 0.36, trim);
          const [low, top, front] = [lid + 0.02, lid + 0.02 + h * (typeof pitch === 'number' ? pitch : 0.65), z + 0.3];
          const tip = tipOf(spec, 'gables');
          if (tip) {
            this.slice(this.wall, front - 0.1, h, low, h * tip, low + (top - low) * (1 - tip), rgb(color ?? spec.wall), false, x);
            this.clipped(x, h + 0.12, low - 0.08, top + 0.04, front, () => D, tip, roof, trim, 0.12);
            continue;
          }
          this.quad(this.wall, [x - h, low, front - 0.1], [x + h, low, front - 0.1], [x, top, front - 0.1], [x, top, front - 0.1], [-h / CLAP_TILE, 0, h / CLAP_TILE, 0, 0, (top - low) / CLAP_TILE, 0, (top - low) / CLAP_TILE], rgb(color ?? spec.wall));
          this.plane([x - h - 0.12, low - 0.08, D], [x - h - 0.12, low - 0.08, front], [x, top + 0.04, front], [x, top + 0.04, D], roof, trim, 0.12);
          this.plane([x + h + 0.12, low - 0.08, front], [x + h + 0.12, low - 0.08, D], [x, top + 0.04, D], [x, top + 0.04, front], roof, trim, 0.12);
        }
      }
    }
    return z;
  }

  /** An ornamental iron post: two slim bars, and a thin band that runs to and fro between them. */
  private ironPost(x: number, y0: number, z: number, y1: number, color: Rgb): void {
    if (this.detail.off) return;
    for (const s of [-1, 1]) this.box(x + s * 0.085 - 0.014, y0, z - 0.014, x + s * 0.085 + 0.014, y1, z + 0.014, color, 'tb');
    const n = Math.max(1, Math.round((y1 - y0) / 0.4));
    for (let i = 0; i < n; i++) {
      const [a, b, s] = [y0 + ((y1 - y0) * i) / n, y0 + ((y1 - y0) * (i + 1)) / n, i % 2 ? 0.075 : -0.075];
      this.panel('solid', [x - s, a, z], [x + s, b - 0.035, z], [x + s, b, z], [x - s, a + 0.035, z], color);
    }
  }

  /** A post by the name `upPosts` gives it: thin and ornamental of iron, or a square one in a color. */
  private stand4(look: string, x: number, y0: number, z: number, y1: number): void {
    const [style, paint] = look.split(' ');
    if (style === 'iron') this.ironPost(x, y0, z, y1, rgb(paint ?? '#26282b'));
    else this.box(x - 0.07, y0, z - 0.07, x + 0.07, y1, z + 0.07, rgb(NAMED[style] ?? style), 'tb');
  }

  /** A small roof on two brackets or posts over a door, its underside at height y. */
  private hood([kind, , out = 0.85, color]: Exclude<NonNullable<HouseSpec['hood']>, string>, half: number, x: number, y: number, z: number, trim: Rgb, roof: Rgb, field: Rgb, posts?: { look: string; land: number; deep: number }): void {
    if (this.detail.off && this.roof.off) return;
    const [x0, x1, top] = [x - half, x + half, color ? rgb(color) : roof];
    if (posts) {
      // On the landing or, where the roof is wider than that, beside it
      const beside = half - 0.1 > posts.land + 0.12;
      const [u, v] = [beside ? half - 0.1 : Math.min(half - 0.1, posts.land - 0.1), z + (beside ? out - 0.13 : Math.min(out - 0.13, posts.deep - 0.12))];
      for (const e of [x - u, x + u]) this.stand4(posts.look, e, Math.min(y - 2.3, this.yardAt(e, v) - 0.1), v, y + 0.1);
    } else for (const [a, b] of [[x0 + 0.08, x0 + 0.16], [x1 - 0.16, x1 - 0.08]]) {
      const [foot, far] = [y - out * 0.7, z + out * 0.78];
      this.panel('solid', [a, foot, z], [b, foot, z], [b, y, far], [a, y, far], trim);
      for (const e of [a, b]) this.panel('solid', [e, foot, z], [e, y, far], [e, y, far], [e, y, z], trim);
    }
    if (kind === 'flat') return this.plane([x0, y + 0.16, z + out], [x1, y + 0.16, z + out], [x1, y + 0.2, z], [x0, y + 0.2, z], top, color ? top : trim, 0.16);
    const under = trim.map((v) => v * 0.85) as Rgb;
    if (kind === 'lean') {
      const rise = 0.12 + out * 0.42;
      this.plane([x0, y + 0.1, z + out], [x1, y + 0.1, z + out], [x1, y + rise, z], [x0, y + rise, z], top, trim, 0.1);
      for (const e of [x0 + 0.02, x1 - 0.02]) this.panel('solid', [e, y, z], [e, y, z + out], [e, y + 0.02, z + out], [e, y + rise - 0.08, z], trim);
      return;
    }
    const [rise, front] = [half * 0.62, z + out];
    this.panel('solid', [x0, y + 0.02, z], [x1, y + 0.02, z], [x1, y + 0.02, front - 0.06], [x0, y + 0.02, front - 0.06], under);
    this.box(x0, y, front - 0.16, x1, y + 0.12, front - 0.05, trim, 'tk');
    this.quad(this.wall, [x0, y + 0.12, front - 0.06], [x1, y + 0.12, front - 0.06], [x, y + 0.12 + rise, front - 0.06], [x, y + 0.12 + rise, front - 0.06], [0, 0, (2 * half) / CLAP_TILE, 0, half / CLAP_TILE, rise / CLAP_TILE, half / CLAP_TILE, rise / CLAP_TILE], field);
    const [low, peak] = [y + 0.1, y + 0.2 + rise];
    this.plane([x0 - 0.1, low, z], [x0 - 0.1, low, front], [x, peak, front], [x, peak, z], top, trim, 0.1);
    this.plane([x1 + 0.1, low, front], [x1 + 0.1, low, z], [x, peak, z], [x, peak, front], top, trim, 0.1);
  }

  /**
   * A ramp from height `top` at (x, z), its inner edge, to one side, in two runs where the first would end too high; rails on both sides. Returns where
   * it ends, or null where there is no room for one that is not too steep.
   */
  private rampDown(x: number, z: number, top: number, s: 1 | -1, free: (x: number, z: number, r: number) => boolean, color: Rgb, cell: Cell, tread: Rgb, skirt: Rgb, masonry: boolean): V2 | null {
    const w = 1.2;
    const need = (d: number): number => (top - this.sodAt(x + s * d, z + w / 2)) * 9;
    let long = 0;
    while (long < 14 && long < need(long) && free(x + s * (long + 0.5), z + w / 2, 0.55)) long += 0.5;
    const twice = long < need(long) * 0.72;
    if (long < 1.5 || (twice && (long < need(1) * 0.32 || !free(x + s * (long + 0.6), z + w * 1.6, 0.55) || !free(x + s * 0.8, z + w * 1.6, 0.5)))) return null;
    const run = (a: number, b: number, ya: number, yb: number, z0: number): void => {
      const n = Math.max(1, Math.round(Math.abs(b - a) / 2.6));
      const at = (t: number, out: number, y = ya + (yb - ya) * t): V3 => [x + s * (a + (b - a) * t), y, z0 + out];
      for (let i = 0; i < n; i++) {
        const [l, r] = s * (b - a) > 0 ? [i / n, (i + 1) / n] : [(i + 1) / n, i / n];
        this.panel('porchFloor', at(l, w), at(r, w), at(r, 0), at(l, 0), tread);
        const low = (t: number): V3 => at(t, w, this.sodAt(x + s * (a + (b - a) * t), z0 + w) - 0.1);
        if (masonry) this.panel('concrete', low(l), low(r), at(r, w), at(l, w), skirt);
        else {
          const down = (t: number): V3 => at(t, w, ya + (yb - ya) * t - 0.2);
          this.panel('solid', down(l), down(r), at(r, w), at(l, w), skirt);
          const [px, , pz] = at(i / n, w - 0.06);
          this.box(px - 0.05, this.yardAt(px, pz) - 0.1, pz - 0.05, px + 0.05, ya + ((yb - ya) * i) / n, pz + 0.05, skirt, 'tb');
        }
      }
      for (const out of twice && z0 === z ? [w - 0.05] : [0.05, w - 0.05]) this.railing(at(0, out), at(1, out), color, cell, 0.88);
    };
    const ground = (d: number, o: number): number => this.sodAt(x + s * d, z + o) + 0.04;
    if (!twice) {
      run(0, long, top, ground(long, w / 2), z);
      return [x + s * long, z + w / 2];
    }
    const [y1, y2] = [ground(0.9, w * 1.5), 0];
    const mid = top - ((top - y1) * long) / (long * 2 - 0.9) + y2;
    run(0, long, top, mid, z);
    run(long, 0.9, mid, y1, z + w);
    const [a, b] = s < 0 ? [x - long - 1.2, x - long] : [x + long, x + long + 1.2];
    this.box(a, this.yardAt((a + b) / 2, z + w) - 0.2, z, b, mid, z + w * 2, tread, 'b', masonry ? 'concrete' : 'solid');
    const out = x + s * (long + 1.15);
    this.railing([out, mid, z + 0.05], [out, mid, z + w * 2 - 0.05], color, cell, 0.88);
    this.railing([x + s * long, mid, z + w * 2 - 0.05], [out, mid, z + w * 2 - 0.05], color, cell, 0.88, false);
    return [x + s * 0.9, z + w * 1.5];
  }

  /** A ramp from height `top` at depth z toward the street, `w` wide. Returns the depth where it ends. */
  private rampAhead(x: number, z: number, top: number, w: number, room: number, color: Rgb, cell: Cell, tread: Rgb, skirt: Rgb): number {
    let long = Math.max(0.8, Math.min(room, top * 7));
    const end = this.sodAt(x, z + long) + 0.04;
    long = Math.max(0.8, Math.min(room, (top - end) * 7));
    const at = (s: number, t: number, y: number): V3 => [x + (s * w) / 2, y, z + long * t];
    this.panel('porchFloor', at(-1, 1, end), at(1, 1, end), at(1, 0, top), at(-1, 0, top), tread);
    const foot = this.yardAt(x, z) - 0.1;
    this.panel('concrete', at(-1, 0, foot), at(-1, 1, end - 0.1), at(-1, 1, end), at(-1, 0, top), skirt);
    this.panel('concrete', at(1, 1, end - 0.1), at(1, 0, foot), at(1, 0, top), at(1, 1, end), skirt);
    for (const s of [-1, 1]) this.railing(at(s * 0.94, 0, top), at(s * 0.94, 1, end), color, cell, 0.88);
    return z + long;
  }

  /** A tower with a pointed roof. Round ones (with ten sides) stand out a third of their width from the house, square ones only a little. */
  private towerOn(spec: HouseSpec, W: number, D: number, room: number, low: number, raise: number, wall: Rgb, trim: Rgb, roof: Rgb, plinth: (x0: number, z0: number, x1: number, z1: number, low: number, raise: number) => void): void {
    const [at, shape, wide, floors, from = 0, steep] = spec.tower!;
    const n = { square: 4, eight: 8, round: 10 }[shape];
    const r = wide / 2 / Math.cos(Math.PI / n);
    const [x, z] = [Math.max(-W + wide * 0.42, Math.min(W - wide * 0.42, at * W)), D - wide / 2 + Math.min(n > 4 ? wide * 0.34 : 0.48, Math.max(0.1, room - 0.3))];
    const turn = Math.PI / n;
    /** Corners from the back around the left side to the front and on, so that each face runs from left to right as seen from outside. */
    const spot = (i: number, k = r): V2 => [x + k * Math.sin(turn + (i * 2 * Math.PI) / n + Math.PI), z + k * Math.cos(turn + (i * 2 * Math.PI) / n + Math.PI)];
    const body = this.bodyOf(spec);
    const [foot, lid] = [from ? raise + from * FLOOR - 0.1 : raise, raise + floors * FLOOR + 0.2];
    const upper = spec.wall2 ? rgb(spec.wall2) : wall;
    const split = spec.wall2 ? Math.max(foot, Math.min(lid, raise + FLOOR + 0.1)) : lid;
    const [e, peak] = [r + (shape === 'square' ? 0.42 : 0.3), lid + (steep ?? wide * (n > 4 ? 0.95 : 0.62))];
    const under = trim.map((v) => v * 0.8) as Rgb;
    for (let i = 0; i < n; i++) {
      const [[ax, az], [bx, bz]] = [spot(i), spot(i + 1)];
      if (!from) plinth(ax, az, bx, bz, low, raise);
      else this.panel('solid', [x, foot, z], [ax, foot, az], [bx, foot, bz], [bx, foot, bz], under);
      this.side(body, ax, az, bx, bz, foot, split, wall);
      this.side(body, ax, az, bx, bz, split, lid, upper);
      const [[cx, cz], [dx, dz]] = [spot(i, e), spot(i + 1, e)];
      const L = Math.hypot(dx - cx, dz - cz) / 2.2;
      const tall = Math.hypot(e, peak - lid) / 2.2;
      this.quad(this.roof, [cx, lid, cz], [dx, lid, dz], [x, peak, z], [x, peak, z], [0, 0, L, 0, L / 2, tall, L / 2, tall], roof);
      this.panel('solid', [cx, lid - 0.18, cz], [dx, lid - 0.18, dz], [dx, lid, dz], [cx, lid, cz], this.fascia ?? trim);
      this.panel('solid', [ax, lid - 0.18, az], [bx, lid - 0.18, bz], [dx, lid - 0.18, dz], [cx, lid - 0.18, cz], under);
      // Windows toward the street and the sides, where the house is not behind the wall
      const long = Math.hypot(bx - ax, bz - az);
      const [nx, nz] = [-(bz - az) / long, (bx - ax) / long];
      const seen = nz > 0.2 || (Math.abs(x + nx * r) > W - 0.4 && nz > -0.5);
      if (!seen || (n > 8 && i % 2)) continue;
      const w = Math.min(0.92, long * 0.72);
      const p = (u: number, y: number): V3 => [(ax + bx) / 2 + ((bx - ax) / long) * u + nx * 0.05, y, (az + bz) / 2 + ((bz - az) / long) * u + nz * 0.05];
      for (let k = from; k < floors - 0.8; k++) for (const u of n === 4 && long > 3 ? [-long * 0.22, long * 0.22] : [0]) {
        const y = raise + k * FLOOR + 0.85;
        this.panel((k + i) % 3 ? 'win' : 'winBlind', p(u - w / 2, y), p(u + w / 2, y), p(u + w / 2, y + 1.5), p(u - w / 2, y + 1.5), trim);
      }
    }
  }

  /**
   * Dormers at places of their own on the front slope of a roof: it rises by `m` from height `e` at depth `d`, up to `top`, and has slopes at its ends with
   * `ends`. `bent` tells how far out a roof that is not one plain slope is at some height.
   */
  private dormersOn(spec: HouseSpec, W: number, w: number, d: number, e: number, m: number, top: number, ends: boolean, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb, bent?: (y: number) => number): void {
    const shut = this.leafOn(spec, 'dormers');
    if (spec.dormerColor) [body, wall] = [this.wall, rgb(spec.dormerColor)];
    const arched = names(spec.arches, 'dormers');
    for (const [at, wide, shape, what, color, inset, tall] of spec.roofDormers ?? []) {
      const kind = shape ?? 'gable';
      const [dw, tone] = [wide / 2, color ? rgb(color) : wall];
      // How far in from the edge of the roof, or as given from the wall below
      const given = inset !== undefined && inset !== null && !bent;
      const set = given ? d - this.f.halfD + inset : bent ? 0.46 : Math.min(1.15, ((top - e) / m) * 0.36);
      const far = ends && !given ? w - set - dw - 0.1 : W - dw - (given ? 0 : 0.15);
      const [x, zf, y0] = [Math.max(-far, Math.min(far, at * W)), d - set, e + m * set - (given ? 0.1 : 0.06)];
      const rise = kind === 'gable' ? Math.min(dw * 0.85, 1.15) : kind === 'hip' ? Math.min(dw * 0.55, 0.7) : 0;
      const y1 = Math.max(y0 + 0.8, Math.min(y0 + (tall ?? 1.42), top - rise - (rise ? 0 : tall ? 0.12 : 0.25)));
      // How much the roof of one without a point rises toward the back, until it meets the main one
      const k = kind === 'shed' ? Math.min(0.2, m * 0.35) : kind === 'flat' ? 0.03 : 0;
      const roofAt = bent ?? ((y: number): number => Math.max(d - (top - e) / m, d - (y - e) / m));
      const zb = rise || bent ? roofAt(y1) : Math.max(d - (top - e) / m, zf - (y1 - y0 - 0.06) / (m - k));
      // Beside the end of a hipped roof there is less roof behind it, so it gets a back of its own
      const open = ends && Math.abs(x) + dw > w - (y1 + rise - e) / m;
      const behind = (y: number): number => (open ? zb : roofAt(y));
      const yb = y1 + k * (zf - zb);
      const front = zf + 0.22;
      this.dormer(spec, { x, dw, zf, zb, y0, y1, yb, rise, kind, front, back: behind, open }, body, tone, trim, roof);
      const panes = [...(what ?? '1'.repeat(wide < 1.75 ? 1 : wide < 2.7 ? 2 : 3))].filter((c) => WINDOWS[c]);
      const each = (wide - 0.22) / Math.max(1, panes.length);
      panes.forEach((c, i) => {
        const [cell, pw, ph] = WINDOWS[c];
        const [u, h] = [x + (i - (panes.length - 1) / 2) * each, Math.min(ph, y1 - y0 - (tall && !rise ? 0.45 : 0.3))];
        // In a tall one they are closer to its roof than to its foot
        const y = tall ? Math.max(y0 + 0.2, y1 - (rise ? 0.05 : 0.22) - h) : y0 + 0.2;
        if (shut && c !== 'o' && c !== 'v') this.leaves(u, y, Math.min(pw, each - 0.06), h, zf, each / 2 + 0.08, shut);
        if (c === 'o') this.fan(u, y + (y1 - y0 - 0.3) / 2, zf, 0.36, 0.36, this.frames ?? trim, true);
        else if (c === 'h') this.lunette(u, y + Math.max(0, (y1 - y0 - 0.9) / 2), zf, Math.min(0.62, dw - 0.2), this.frames ?? trim);
        else if (c === 'r' || arched) this.archTop(u, y, Math.min(0.95, pw, each - 0.06), y1 - 0.1 + rise * 0.32, zf, trim);
        else this.hung('f', u, y, Math.min(pw, each - 0.06), h, cell, trim, 0.04, zf);
      });
    }
  }

  /** A window with a half round on top, which ends at y1. */
  private archTop(x: number, y: number, w: number, y1: number, z: number, trim: Rgb): void {
    const h = Math.max(0.35, Math.min(1.1, y1 - w / 2 - y));
    this.hung('f', x, y, w, h, 'win', trim, 0.04, z);
    this.fan(x, y + h, z, w / 2, w / 2, this.frames ?? trim);
  }

  /**
   * The walls and the roof of a dormer that looks along z: its middle, half its width, its front and back, heights of its foot, of the edge of its roof and of that at the
   * back, and how much the roof rises to a point. `back` tells how far out the main roof is at some height.
   */
  private dormer(spec: HouseSpec, { x, dw, zf, zb, y0, y1, yb, rise, kind, front, back, open, thick = 0.11 }: { x: number; dw: number; zf: number; zb: number; y0: number; y1: number; yb: number; rise: number; kind: string; front: number; back: (y: number) => number; open: boolean; thick?: number }, body: Buf, tone: Rgb, trim: Rgb, roof: Rgb): void {
    this.side(body, x - dw, zf, x + dw, zf, y0, y1, tone);
    for (const s of [-1, 1]) {
      const p: V3[] = [[x + s * dw, y0, zf], [x + s * dw, y0, zb], [x + s * dw, yb, zb], [x + s * dw, y1, zf]];
      const [L, H] = [(zf - zb) / CLAP_TILE, (y1 - y0) / CLAP_TILE];
      if (s > 0) this.quad(body, p[0], p[1], p[2], p[3], [0, 0, L, 0, L, H, 0, H], tone);
      else this.quad(body, p[1], p[0], p[3], p[2], [0, 0, L, 0, L, H, 0, H], tone);
    }
    if (open) this.side(body, x + dw, zb, x - dw, zb, y0 - 0.6, yb, tone);
    if (!rise) this.plane([x - dw - 0.2, y1, front], [x + dw + 0.2, y1, front], [x + dw + 0.2, yb + 0.02, zb], [x - dw - 0.2, yb + 0.02, zb], roof, trim, 0.14);
    else if (kind === 'hip') {
      const [o, hi, r] = [dw + 0.2, y1 + rise, Math.max(zb, front - dw - 0.2)];
      this.plane([x - o, y1, front], [x + o, y1, front], [x, hi, r], [x, hi, r], roof, trim, 0.12);
      this.plane([x + o, y1, front], [x + o, y1, zb], [x, hi, back(hi)], [x, hi, r], roof, trim, 0.12);
      this.plane([x - o, y1, zb], [x - o, y1, front], [x, hi, r], [x, hi, back(hi)], roof, trim, 0.12);
    } else {
      const tip = tipOf(spec, 'dormers');
      const [o, lo, hi] = [dw + 0.16, y1 - (0.16 * rise) / dw + 0.03, y1 + rise + 0.05];
      const [t, h] = [dw / CLAP_TILE, (rise * (1 - tip)) / CLAP_TILE];
      this.quad(body, [x - dw, y1, zf], [x + dw, y1, zf], [x + dw * tip, y1 + rise * (1 - tip), zf], [x - dw * tip, y1 + rise * (1 - tip), zf], [0, 0, t * 2, 0, t * (1 + tip), h, t * (1 - tip), h], tone);
      if (tip) this.clipped(x, o, lo, hi, front, back, tip, roof, trim, thick);
      else {
        this.plane([x - o, lo, back(lo)], [x - o, lo, front], [x, hi, front], [x, hi, back(hi)], roof, trim, thick);
        this.plane([x + o, lo, front], [x + o, lo, back(lo)], [x, hi, back(hi)], [x, hi, front], roof, trim, thick);
      }
    }
  }

  /** Shutters on both sides of a window in a gable or dormer, narrower where there is less `room` from its middle to the end of the wall. */
  private leaves(x: number, y: number, w: number, h: number, z: number, room: number, color: Rgb): void {
    const k = Math.min(0.34, room - w / 2 - 0.07);
    if (k > 0.13) for (const s of [-1, 1]) this.hung('f', x + s * (w / 2 + 0.03 + k / 2), y, k, h, 'shutter', color, 0.04, z);
  }

  /** Color of the shutters in gables ('attic') or dormers, if they have any. */
  private leafOn({ shutters, shuttersOn }: HouseSpec, what: 'attic' | 'dormers'): Rgb | null {
    return shutters && names(shuttersOn, what) ? rgb(shutters) : null;
  }

  /** Points of the roof over one of the walls, from its edge up to the ridge: how far out and how high. None where there is no slope over it. */
  private slopeOver(spec: HouseSpec, W: number, D: number, eave: number, wall: -1 | 0 | 1): V2[] | null {
    const { type, pitch } = spec;
    const uneven = unevenRoof(spec, W, D, eave);
    if (type === 'hip') {
      const [w, d, m] = [W + 0.5, D + 0.5, pitch ?? 0.52];
      const [from, h] = [wall ? w : d, Math.min(w, d)];
      return [[from, eave - 0.06], [from - h, eave - 0.06 + h * m]];
    }
    if (type === 'dutch' && !wall) {
      const { m, bend, top, wall: z } = dutchRoof(pitch, D, eave);
      const low = dormerSpan(spec, W) ? z : bend[0];
      return [[low, top + 0.05 - m * low], [0, top + 0.05]];
    }
    if (type === 'gambrel' && wall) return [[W + 0.24, eave - 0.3], [W * 0.74 + 0.05, eave + 2.4], [0, eave + 2.35 + W * 0.74 * 0.52 + 0.06]];
    if (type !== (wall ? 'gable' : 'side')) return null;
    const [H, m, o] = wall ? [W, pitch ?? 0.72, 0.266] : [D, pitch ?? 0.6, uneven ? 0.266 : 0.304];
    if (!uneven) return [[H + o, eave - o * m], [0, eave + H * m + 0.06]];
    const s = wall || 1;
    const k = (uneven.top - uneven.edge(s)) / (H - s * uneven.at);
    return [[H + o, uneven.edge(s) - o * k], [s * uneven.at, uneven.top + 0.06]];
  }

  /** Turns the front to one side of the house, so that what is drawn as if it were in front stands there. Returns how it was. */
  private turnTo(s: -1 | 1): Frame {
    const { f } = this;
    this.f = { ...f, nx: f.rx * s, nz: f.rz * s, rx: -f.nx * s, rz: -f.nz * s, halfW: f.halfD, halfD: f.halfW };
    return f;
  }

  /** Dormers on the slopes over the side walls. */
  private sideDormersOn(spec: HouseSpec, W: number, D: number, eave: number, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb, join?: Join): void {
    const list = spec.sideDormers;
    if (!list || list === 'none') return;
    const shut = this.leafOn(spec, 'dormers');
    const hip = spec.type === 'hip';
    for (const s of [-1, 1] as const) for (const [side, from, to, kind = 'shed', what, color, inset, tall] of list) {
      const line = side === (s < 0 ? 'right' : 'left') || join?.side === s ? null : this.slopeOver(spec, W, D, eave, s);
      const [near, far] = [Math.min(D - 0.2, D - from), Math.max(0.1 - D, D - to)];
      if (!line || near - far < 0.7) continue;
      const own = color ?? spec.dormerColor;
      const [buf, tone] = own ? [this.wall, rgb(own)] : [body, wall];
      const small = kind === 'gable' || kind === 'hip' || kind === 'flat';
      const [set, dw, x] = [inset ?? (small ? 0.55 : 0), (near - far) / 2, (-s * (near + far)) / 2];
      const [main, [ridge, lid], up] = [roofLine(line), line[line.length - 1], set < 0.12];
      const edge = spec.type === 'gable' ? unevenRoof(spec, W, D, eave)?.edge(s) ?? eave : eave;
      const zf = W - set;
      // On a hipped roof the slope at the end is lower than the one it stands on
      const y0 = Math.max(edge - 0.1, Math.min(up ? edge - 0.1 : main.y(zf) - 0.06, hip ? eave - 0.16 + (spec.pitch ?? 0.52) * (D + 0.5 - Math.abs(x) - dw) : 99));
      const steep = (lid - line[0][1]) / (line[0][0] - ridge);
      const rise = kind === 'cross' ? Math.max(0.4, Math.min(dw * Math.max(0.8, steep), lid - 0.1 - edge)) : kind === 'gable' ? Math.min(dw * 0.85, 1.25) : kind === 'hip' ? Math.min(dw * 0.55, 0.8) : 0;
      const y1 = kind === 'cross' ? edge : Math.max(y0 + 0.7, Math.min(small ? y0 + (tall ?? 1.42) : tall ? y0 + tall : up ? edge + 2.2 : y0 + 1.6, lid - rise - (rise ? 0.05 : 0.22)));
      // A roof without a point rises a little toward the back, until it meets the main one
      const k = rise ? 0 : kind === 'flat' ? 0.03 : Math.max(0.04, Math.min(0.42, (lid - 0.03 - y1) / (zf - ridge)));
      let zb = rise ? main.z(y1) : ridge;
      if (!rise) for (let i = 1; i < line.length; i++) {
        const [g, h] = [line[i - 1], line[i]].map(([z, y]) => y1 + k * (zf - z) - y);
        if (g > 0 && h <= 0) zb = Math.min(zf - 0.1, line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * g) / (g - h));
      }
      const yb = y1 + k * (zf - zb);
      const f = this.turnTo(s);
      const open = hip && Math.abs(x) + dw > D + 0.5 - (Math.max(yb, y1 + rise) - eave) / (spec.pitch ?? 0.52);
      this.dormer(spec, { x, dw, zf, zb, y0, y1, yb, rise, kind: kind === 'cross' ? 'gable' : kind, front: zf + (small ? 0.22 : 0.3), back: (y) => (open ? zb : Math.min(main.z(y), zf + 0.2)), open, thick: small ? 0.11 : 0.16 }, buf, tone, trim, roof);
      if (set < -0.05) this.panel('solid', [x - dw, y0, W], [x + dw, y0, W], [x + dw, y0, zf], [x - dw, y0, zf], trim.map((v) => v * 0.8) as Rgb);
      const [row, end] = (what ?? '').split('/');
      const letters = [...(row || (what === '' ? '' : kind === 'cross' ? (rise > 1.2 ? '1' : 's') : '1'.repeat(Math.max(1, Math.min(6, Math.round((dw * 2 - 0.4) / (small ? 1.3 : 2.3)))))))].filter((c) => WINDOWS[c]);
      const each = kind === 'cross' ? 1.15 : (dw * 2 - 0.22) / Math.max(1, letters.length);
      letters.forEach((c, i) => {
        const [cell, pw, ph] = WINDOWS[c];
        const u = x + (i - (letters.length - 1) / 2) * each;
        const w = Math.min(pw, each - 0.06);
        const h = Math.min(ph, kind === 'cross' ? rise * 0.5 : y1 - y0 - (small ? 0.3 : 0.5));
        const y = kind === 'cross' ? edge + rise * 0.16 : small ? y0 + 0.2 : y1 - 0.24 - h;
        if (isRound(c)) return this.paneAt(c, u, kind === 'cross' ? y : y1 - 1.1, zf, h, trim);
        this.hung('f', u, y, w, h, cell, trim, 0.04, zf);
        if (shut && c !== 'v' && c !== 's') this.leaves(u, y, w, h, zf, kind === 'cross' ? (dw * (rise - (y + h - edge))) / rise : each / 2, shut);
      });
      // Boards at the corners of long ones
      const boards = !rise && dw > 1.2 && buf !== this.plaster;
      if (boards) for (const e of [-1, 1]) this.hung('f', x + e * (dw - 0.05), y0, 0.1, y1 - y0, 'solid', trim, 0.02, zf);
      this.f = f;
      if (boards) this.hung('f', s * (zf - 0.05), y0, 0.1, y1 - y0, 'solid', trim, 0.02, near);
      const pane = WINDOWS[end ?? ''];
      if (!pane || rise) continue;
      const w = end === 'o' ? 0.8 : pane[1];
      const [u, foot] = [zf - 0.3 - w / 2, main.y(zf - 0.3 - w * (end === 'o' ? 0.75 : 1)) + 0.15];
      const h = Math.min(pane[2], y1 - 0.2 - foot);
      if (h > 0.4 && end === 'o') this.fan(s * u, y1 - 0.2 - h / 2, near, h / 2, h / 2, this.frames ?? trim, true);
      else if (h > 0.4) this.paneAt(end, s * u, y1 - 0.2 - h, near, h, trim);
    }
  }

  /** Windows in the roof. */
  private skylightsOn(spec: HouseSpec, W: number, D: number, eave: number): void {
    if (this.detail.off) return;
    for (const [where, a, b] of spec.skylights ?? []) {
      const s = where === 'left' ? -1 : where === 'right' ? 1 : 0;
      const line = this.slopeOver(spec, W, D, eave, s);
      if (!line) continue;
      const [x, up] = s ? [-s * (D - a), b ?? 0.5] : [(where as number) * W, a];
      // Within the piece of the slope that its middle is on
      const mid = line[0][0] + (line[line.length - 1][0] - line[0][0]) * Math.max(0.12, Math.min(0.88, up));
      const i = Math.max(1, line.findIndex((p) => p[0] <= mid));
      const [p, q] = [line[i - 1], line[i]];
      const L = Math.hypot(p[0] - q[0], q[1] - p[1]);
      const [dz, dy] = [(p[0] - q[0]) / L, (q[1] - p[1]) / L];
      const y = p[1] + ((p[0] - mid) / dz) * dy;
      const at = (u: number, v: number): V3 => [x + u, y + v * dy + 0.07 * dz, mid - v * dz + 0.07 * dy];
      const f = s ? this.turnTo(s) : this.f;
      this.panel('winDark', at(-0.4, -0.5), at(0.4, -0.5), at(0.4, 0.5), at(-0.4, 0.5), rgb('#3d3f43'));
      this.f = f;
    }
  }

  /** Rounds off the upper corners of an opening between two posts. */
  private arch(x0: number, x1: number, y: number, z: number, color: Rgb): void {
    const [w, h] = [(x1 - x0) / 2, Math.min(0.7, (x1 - x0) * 0.4)];
    const at = (i: number): V3 => [(x0 + x1) / 2 - w * Math.cos((i * Math.PI) / 8), y - h * (1 - Math.sin((i * Math.PI) / 8)), z];
    for (let i = 0; i < 8; i++) {
      const [a, b] = [at(i), at(i + 1)];
      this.panel('solid', a, b, [b[0], y, z], [a[0], y, z], color);
    }
  }

  /** A narrow roof along the front between two floors, boxed in below. */
  private strip(x0: number, x1: number, y: number, z: number, out: number, trim: Rgb, roof: Rgb, look?: string): void {
    const [low, rise] = [y - 0.3, Math.min(0.6, 0.22 + out * 0.5)];
    this.plane([x0, low, z + out], [x1, low, z + out], [x1, low + rise, z], [x0, low + rise, z], roof, trim, 0.15);
    const edge = this.fascia ?? trim;
    this.panel('solid', [x0, low - 0.15, z], [x1, low - 0.15, z], [x1, low - 0.15, z + out], [x0, low - 0.15, z + out], edge.map((v) => v * 0.8) as Rgb);
    for (const x of [x0, x1]) this.panel('solid', [x, low - 0.15, z], [x, low - 0.15, z + out], [x, low - 0.1, z + out], [x, low + rise - 0.1, z], edge);
    if (out < 1 && !look) return;
    const n = Math.max(1, Math.round((x1 - x0) / 3));
    for (let i = 0; i <= n; i++) {
      const x = x0 + 0.25 + (i * (x1 - x0 - 0.5)) / n;
      if (look) {
        this.pillar(x, z + out - 0.2, low - 0.1, look);
        continue;
      }
      this.box(x - 0.05, this.yardAt(x, z + out - 0.15) - 0.1, z + out - 0.2, x + 0.05, low - 0.1, z + out - 0.1, trim, 'tb');
    }
  }

  public railing(a: V3, b: V3, color: Rgb, cell: Cell, h = 0.92, posts = true): void {
    if (this.detail.off || color === NO_RAIL) return;
    const { gate } = this;
    if (gate && Math.abs(a[1] - gate.at[1]) < 0.3 && Math.abs(a[1] - b[1]) < 0.01) {
      // Open where outside stairs leave the deck
      const k = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]) ? 0 : 2;
      const [p, q] = a[k] < b[k] ? [a, b] : [b, a];
      const [lo, hi] = [gate.at[k] - gate.half, gate.at[k] + gate.half];
      if (Math.abs(a[2 - k] - gate.at[2 - k]) < 0.3 && hi > p[k] + 0.02 && lo < q[k] - 0.02) {
        const cut = (v: number): V3 => (k ? [a[0], a[1], v] : [v, a[1], a[2]]);
        this.gate = null;
        if (lo - p[k] > 0.12) this.railing(p, cut(lo), color, cell, h);
        if (q[k] - hi > 0.12) this.railing(cut(hi), q, color, cell, h);
        this.gate = gate;
        return;
      }
    }
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (L < 0.12) return;
    const n = Math.max(1, Math.round(L / 1.25));
    for (let i = 0; i < n; i++) {
      const p = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const [q, r] = [p(i / n), p((i + 1) / n)];
      this.panel(cell, q, r, [r[0], r[1] + h, r[2]], [q[0], q[1] + h, q[2]], color);
    }
    if (!posts) return;
    for (const p of [a, b]) this.box(p[0] - 0.055, p[1] - 0.02, p[2] - 0.055, p[0] + 0.055, p[1] + h + 0.1, p[2] + 0.055, color, 'b');
  }

  /** Where outside stairs leave the rail of an upper deck, and half as wide as the opening is. */
  private gate: { at: V3; half: number } | null = null;

  /** Outside stairs on posts, open below, with a rail on both sides. */
  private flight({ s, x, z, wide, y, n, rise, foot, land }: Flight, tread: Rgb, paint: Rgb, rail: Rgb, railCell: Cell): void {
    if (this.detail.off) return;
    /** A point on them: so far along, so far across, so high. */
    const p = (u: number, v: number, h: number): V3 => (s ? [x + s * u, h, z + v] : [x + v, h, z + u]);
    /** Draws a face so that it looks to that side. */
    const lay = (c: Cell, q: [V3, V3, V3, V3], out: V3, color: Rgb): void => {
      const [u, v] = [q[1], q[3]].map((e) => e.map((w, i) => w - q[0][i]));
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) q = [q[1], q[0], q[3], q[2]];
      this.panel(c, q[0], q[1], q[2], q[3], color);
    };
    const [ahead, side]: V3[] = s ? [[s, 0, 0], [0, 0, 1]] : [[0, 0, 1], [1, 0, 0]];
    const L = n * UP_RUN;
    if (land) {
      const [a, b, out] = [Math.min(x, x - s * wide), Math.max(x, x - s * wide), z + wide];
      this.box(a, y - 0.2, z, b, y, out, paint, 'k');
      this.railing([a, y, out - 0.05], [b, y, out - 0.05], rail, railCell);
      this.railing([x - s * (wide - 0.05), y, z], [x - s * (wide - 0.05), y, out - 0.05], rail, railCell, 0.92, false);
      for (const e of [a + 0.08, b - 0.08]) this.box(e - 0.06, this.yardAt(e, out - 0.1) - 0.1, out - 0.16, e + 0.06, y - 0.2, out - 0.04, paint, 'tb');
    }
    for (let i = 0; i < n; i++) {
      const [u, h] = [i * UP_RUN, y - i * rise];
      lay('porchFloor', [p(u, 0, h), p(u + UP_RUN, 0, h), p(u + UP_RUN, wide, h), p(u, wide, h)], [0, 1, 0], tread);
      lay('solid', [p(u + UP_RUN, 0, h - rise), p(u + UP_RUN, wide, h - rise), p(u + UP_RUN, wide, h), p(u + UP_RUN, 0, h)], ahead, paint);
    }
    for (const v of [0, wide]) {
      lay('solid', [p(0, v, y - 0.36), p(L, v, foot - 0.1), p(L, v, foot + rise * 0.6), p(0, v, y)], side.map((e) => (v ? e : -e)) as V3, paint);
      this.railing(p(0, v, y), p(L - 0.05, v, foot + rise), rail, railCell);
      if (y - foot > 1.4) {
        const [a, b] = [p(L * 0.45, v ? v - 0.05 : 0.05, 0), y - 0.45 * n * rise - 0.3];
        this.box(a[0] - 0.05, this.yardAt(a[0], a[2]) - 0.1, a[2] - 0.05, a[0] + 0.05, b, a[2] + 0.05, paint, 'tb');
      }
    }
    lay('solid', [p(0, 0, y - 0.34), p(L, 0, foot - 0.08), p(L, wide, foot - 0.08), p(0, wide, y - 0.34)], [0, -1, 0], paint.map((e) => e * 0.6) as Rgb);
  }

  /** Height of the yard at a spot, from where the house's own heights are counted. */
  private yardAt(x: number, z: number): number {
    const f = this.f;
    return getTerrainHeight(f.cx + f.rx * x + f.nx * z, f.cz + f.rz * x + f.nz * z) - this.y0;
  }

  /** Height of a yard that is raised behind a wall at the sidewalk, or null where it is not. */
  private lawn: ((x: number, z: number) => number | null) | null = null;

  /** Height of the yard at a spot, on what fills it up behind a wall at the sidewalk. */
  private sodAt(x: number, z: number): number {
    return this.lawn?.(x, z) ?? this.yardAt(x, z);
  }

  /** Where a wall at the sidewalk can stand from x0 to x1: just behind the sidewalk, as far as nothing is in its way. */
  private browOf(x0: number, x1: number, D: number, room: number, site: HouseSite): V2[] | null {
    const { f } = this;
    const world = (x: number, z: number): V2 => [f.cx + f.rx * x + f.nx * z, f.cz + f.rz * x + f.nz * z];
    const n = Math.max(2, Math.ceil((x1 - x0) / 1.9));
    const spots = Array.from({ length: n + 1 }, (_, i): V2 | null => {
      const x = x0 + ((x1 - x0) * i) / n;
      // The room in front of the middle of the house may end at a porch that the outline on the map takes in, and the street can turn away
      const most = room + Math.abs(x) * 0.8 + 4;
      let [t, over] = [Math.min(room, most), 0];
      for (let k = 0; k < 7; k++) {
        over = site.curb(...world(x, D + t)) - 2.05;
        if (Math.abs(over) < 0.03) break;
        t = Math.max(0, Math.min(most, t + over * 0.97));
      }
      // Right in front of the house it can only be its own outline that is in the way, which takes in its porch
      return Math.abs(over) < 0.06 && t > 0.7 && !(site.blocked(...world(x, D + t - 0.15), 0.1) && (Math.abs(x) > this.f.halfW - 0.05 || t > 2.8)) ? [x, D + t] : null;
    });
    // The longest piece without a gap, or a corner that no street has
    let [best, now]: V2[][] = [[], []];
    for (const p of spots) {
      const last = now[now.length - 1];
      now = p ? (last && (Math.abs(p[1] - last[1]) > (p[0] - last[0]) * 1.3 || site.curb(...world((p[0] + last[0]) / 2, (p[1] + last[1]) / 2)) < 1.9) ? [p] : [...now, p]) : [];
      if (now.length > best.length) best = now;
    }
    return best.length > 1 ? best : null;
  }

  /** Steps from the yard up to `top`, ending against depth z0 (front) or running along the wall. `side` is what their sides look like, `free` those that can be seen from the back too. */
  private steps(x: number, z0: number, top: number, w: number, dir: 'front' | 'left' | 'right', tread: Rgb, rail: Rgb, railCell: Cell, skirt: Rgb, open: boolean, side: Cell = 'solid', free = false): void {
    if (this.detail.off) return;
    const run = 0.265;
    const s = dir === 'right' ? 1 : -1;
    // The foot of the stairs stands on the yard where it is, which on a slope is higher or lower than by the wall
    let foot = 0;
    let n = Math.max(1, Math.round(top / 0.19));
    for (let k = 0; k < 4; k++) {
      const y = dir === 'front' ? this.sodAt(x, z0 + n * run) : this.sodAt(x + s * n * run, z0 + w / 2);
      foot = Math.abs(y) < 0.12 ? 0 : Math.max(-1.6, Math.min(top - 0.19, y));
      n = Math.max(1, Math.round((top - foot) / 0.19));
    }
    const rise = (top - foot) / n;
    if (dir === 'front') {
      for (let i = 0; i < n; i++) {
        const y = top - i * rise;
        const z = z0 + i * run;
        this.panel('porchFloor', [x - w / 2, y, z + run], [x + w / 2, y, z + run], [x + w / 2, y, z], [x - w / 2, y, z], tread);
        this.panel('solid', [x - w / 2, y - rise, z + run], [x + w / 2, y - rise, z + run], [x + w / 2, y, z + run], [x - w / 2, y, z + run], skirt);
      }
      const end = z0 + n * run;
      for (const s of [-1, 1]) {
        const sx = x + (s * w) / 2;
        const tri: [V3, V3, V3, V3] = s < 0
          ? [[sx, Math.min(0, foot), z0], [sx, foot, end], [sx, foot + 0.02, end], [sx, top, z0]]
          : [[sx, foot, end], [sx, Math.min(0, foot), z0], [sx, top, z0], [sx, foot + 0.02, end]];
        this.panel(side, ...tri, skirt);
        if (n >= 2) this.railing([sx, top, z0], [sx, foot + rise, end - 0.05], rail, railCell);
      }
      return;
    }
    const z1 = z0 + w;
    const xEnd = x + s * n * run;
    for (let i = 0; i < n; i++) {
      const y = top - i * rise;
      const [xa, xb] = [x + s * i * run, x + s * (i + 1) * run];
      const [l, r] = s > 0 ? [xa, xb] : [xb, xa];
      this.panel('porchFloor', [l, y, z1], [r, y, z1], [r, y, z0], [l, y, z0], tread);
      if (s > 0) this.panel('solid', [xb, y - rise, z1], [xb, y - rise, z0], [xb, y, z0], [xb, y, z1], skirt);
      else this.panel('solid', [xb, y - rise, z0], [xb, y - rise, z1], [xb, y, z1], [xb, y, z0], skirt);
    }
    const [l, r] = s > 0 ? [x, xEnd] : [xEnd, x];
    const [yl, yr] = s > 0 ? [top - 0.1, foot + 0.02] : [foot + 0.02, top - 0.1];
    const [fl, fr] = s > 0 ? [Math.min(0, foot), foot] : [foot, Math.min(0, foot)];
    for (const z of free ? [z1, z0] : [z1]) {
      this.panel(open ? 'lattice' : side, [l, fl, z], [r, fr, z], [r, yr, z], [l, yl, z], skirt);
      this.railing([x, top, z], [xEnd, foot + rise, z], rail, railCell);
    }
  }

  /** Shop with a flat roof on the right side of a house, its front at z. */
  private shopWing(x: number, z: number, w: number, low: number, wall: Rgb): void {
    const [x1, back, top] = [x + w, z - 7, 3.5];
    const metal = rgb('#8f9398');
    const dark = rgb('#2a2c30');
    this.side(this.wall, x, z, x1, z, low, top, wall);
    this.side(this.wall, x1, z, x1, back, low, top, wall);
    this.side(this.wall, x1, back, x, back, low, top, wall);
    this.box(x - 0.02, top, back - 0.12, x1 + 0.14, top + 0.14, z + 0.14, rgb('#d8d8d5'), '', 'concrete');
    const glass = w - 1.75;
    this.hung('f', x + 0.3 + glass / 2, 0.55, glass, 1.95, 'shop', metal, 0.05, z);
    this.hung('f', x1 - 0.8, 0.05, 1.02, 2.2, 'shopDoor', metal, 0.05, z);
    this.box(x + 0.15, 2.6, z, x1 - 0.15, 3.3, z + 0.12, dark, 'k');
  }

  /** Gives a building its own age. Most show some, a few have just been redone. */
  public age(x: number, z: number, clean = spotHash(x, z, 40) < 0.12): void {
    this.clean = clean;
    const [light, yellow] = [0.95 + 0.09 * spotHash(x, z, 41), clean ? 0 : 0.07 * spotHash(x, z, 42) ** 2];
    this.tint = [light, light * (1 - yellow * 0.4), light * (1 - yellow)];
  }

  /** Shop on the ground floor of a house: brick up to the floor above, glass on both sides of the shop door, and the door to the flats at doorX. */
  private groundShop(shop: NonNullable<HouseSpec['shop']>, W: number, D: number, low: number, raise: number, doorX: number): void {
    const [z, top, metal] = [D + 0.07, raise + FLOOR - 0.05, rgb('#8f9398')];
    this.side(this.brick, -W, z, W, z, low, top, rgb(shop.wall));
    this.box(-W, top, D, W, top + 0.1, z + 0.08, rgb('#d8d8d5'), 'kb');
    const [a, b] = doorX < 0 ? [doorX + 0.7, W - 0.25] : [-W + 0.25, doorX - 0.7];
    const [mid, glass] = [(a + b) / 2, (b - a) / 2 - 0.7];
    this.hung('f', mid, raise + 0.02, 1.02, 2.1, 'shopDoor', metal, 0.05, z);
    if (glass > 0.5) for (const e of [-1, 1]) this.hung('f', mid + e * (0.62 + glass / 2), raise + 0.55, glass, 1.5, 'shop', metal, 0.05, z);
    if (shop.awning) {
      const [c, y, out] = [rgb(shop.awning), raise + 2.1, z + 0.85];
      const under = c.map((v) => v * 0.5) as Rgb;
      this.quad(this.detail, [-W + 0.05, y, out], [W - 0.05, y, out], [W - 0.05, top + 0.1, z], [-W + 0.05, top + 0.1, z], this.cell('solid'), c);
      this.quad(this.detail, [W - 0.05, y, out], [-W + 0.05, y, out], [-W + 0.05, top + 0.1, z], [W - 0.05, top + 0.1, z], this.cell('solid'), under);
      this.box(-W + 0.05, y - 0.2, out - 0.04, W - 0.05, y, out, c, 'tb');
    } else if (shop.sign) this.box(-W + 0.1, top - 0.55, z, W - 0.1, top - 0.02, z + 0.12, rgb(shop.sign), 'k');
  }

  /** Draws a house, or with `join` a lower part of one, which has no yard, chimney or age of its own. */
  public build(frame: Frame, spec: HouseSpec, site: HouseSite, seed: number, join?: Join): Built {
    const R = rand(seed);
    if (!join) this.age(frame.cx, frame.cz);
    const f = { ...frame };
    if (spec.size) {
      // Keep the front where it is and let the real depth run back from it
      const d = spec.size[1] / 2;
      f.cx += f.nx * (f.halfD - d);
      f.cz += f.nz * (f.halfD - d);
      [f.halfW, f.halfD] = [spec.size[0] / 2, d];
    }
    if (spec.shift) {
      f.cx += f.rx * spec.shift;
      f.cz += f.rz * spec.shift;
    }
    if (spec.back) {
      f.halfD -= spec.back / 2;
      f.cx -= (f.nx * spec.back) / 2;
      f.cz -= (f.nz * spec.back) / 2;
    }
    if (spec.wing) {
      f.halfW -= spec.wing[0] / 2;
      f.cx -= (f.rx * spec.wing[0]) / 2;
      f.cz -= (f.rz * spec.wing[0]) / 2;
    }
    // What stands in front of the rest is where the outline ends, and the rest is behind it
    const { parts } = spec;
    const ahead = Math.max(0, ...(parts ?? []).map((p) => -(p.back ?? 0)), ...(spec.gables ?? []).map((g) => g[4] ?? 0), spec.fore?.[2] ?? 0);
    if (ahead) {
      f.halfD -= ahead / 2;
      f.cx -= (f.nx * ahead) / 2;
      f.cz -= (f.nz * ahead) / 2;
    }
    const deep = parts || spec.carport || spec.frontGarage || spec.yardWall || (spec.garage !== undefined && (Array.isArray(spec.garage) || spec.raise < 2)) ? 18 : 9;
    const behind = join?.behind ?? (ahead || parts || spec.gables || spec.carport || spec.portico || spec.columns ? ahead + (spec.back ?? 0) : 0);
    // The highest part takes what the others leave of the front. Its middle is this far to the right of the middle of the house
    const whole = f.halfW;
    const [end0, end1] = [Math.max(-1, ...(parts ?? []).filter((p) => p.span[0] <= -0.99).map((p) => p.span[1])), Math.min(1, ...(parts ?? []).filter((p) => p.span[0] > -0.99).map((p) => p.span[0]))];
    const middle = ((end0 + end1) / 2) * whole;
    let all = spec;
    if (parts) {
      spec = share(spec, end0, end1);
      if (doorAside(all)) spec.sideDoor = all.sideDoor;
      f.halfW *= (end1 - end0) / 2;
      f.cx += f.rx * middle;
      f.cz += f.rz * middle;
    }
    // Room between the front wall and the sidewalk
    const reach = (x = 0): number => {
      let far = 0;
      for (let t = 0.25; t <= deep + behind; t += 0.25) {
        const wx = f.cx + f.rx * x + f.nx * (f.halfD + t);
        const wz = f.cz + f.rz * x + f.nz * (f.halfD + t);
        if (site.curb(wx, wz) < 2.0 || (t > 1 + behind && site.blocked(wx, wz, 0.05))) break;
        far = t;
      }
      return far;
    };
    let entry: EntryType = spec.decks || spec.portico ? 'porch' : doorAside(spec) ? 'none' : spec.entry ?? 'stoop';
    let wantStairs = (spec.stairs?.replace('end ', '').replace('both', 'right') ?? 'front') as 'front' | 'left' | 'right';
    const depth = { stoop: spec.tight ? 0.62 : 1.05, vestibule: 1.45, sunporch: 1.9, porch: spec.decks && spec.deckIn ? 0 : (spec.decks && spec.deckOut) || 1.9, ground: 0, none: 0 };
    let room = reach();
    // City outlines include the porch, so when the front is tight the wall behind it steps back
    let short = Math.min(depth[entry] * 0.95, depth[entry] + 0.5 - room);
    if (spec.deckOut) short = Math.min(short, f.halfD * 2 - 5);
    if (short > 0.1 && f.halfD > 3.4) {
      f.halfD -= short / 2;
      f.cx -= (f.nx * short) / 2;
      f.cz -= (f.nz * short) / 2;
      room += short;
    }
    if (spec.deckOut && entry === 'porch' && !spec.deckIn) depth.porch = Math.max(1.2, Math.min(depth.porch, room - 0.4));
    if (depth[entry] > room + 0.9 && entry !== 'stoop') entry = 'stoop';
    // What stands behind the front part takes the rest of the depth, where it is about as wide
    const rear = spec.behind ?? spec.above;
    const front0 = rear ? Math.max(spec.behind ? 1.2 : 0.4, Math.min(f.halfD * 2 - 1.5, rear.back ?? (spec.behind ? 4 : 1.5))) : 0;
    const rest = spec.behind && spec.behind.span[1] - spec.behind.span[0] > 1.32 ? f.halfD * 2 - front0 : 0;
    if (rest) {
      f.halfD = front0 / 2;
      f.cx += (f.nx * rest) / 2;
      f.cz += (f.nz * rest) / 2;
    }
    this.f = f;
    const { halfW: W, halfD: D } = f;
    const ground = (x: number, z: number): number => getTerrainHeight(f.cx + f.rx * x + f.nx * z, f.cz + f.rz * x + f.nz * z);
    // ---- a wall along the sidewalk, and the yard behind it, which the house stands on
    const brow = spec.yardWall && !(join && 'level' in join) ? this.browOf(-whole - 0.6 - middle, whole + 0.6 - middle, D, room, site) : null;
    const spans = fenced(spec);
    /** Whether the wall and what is behind it are there at a spot. */
    const banked = (x: number): boolean => !!brow && x > brow[0][0] - 0.01 && x < brow[brow.length - 1][0] + 0.01 && (!spans || spans.some(([a, b]) => x > a * W && x < b * W));
    let fill = 0;
    // Where a garage or a door is below the living floor, what is in front of those stays as low as the street
    let pit = spec.garage !== undefined || !!spec.lowDoors || !!spec.carport;
    /** Whether the walk to the front door stays that low too, between raised yards on both sides: where there is no room for steps up to them. */
    let sunken = false;
    if (brow && all.yardWall) {
      const [stuff, tall, level, pillars] = all.yardWall;
      [fill, sunken] = [Math.min(tall, Math.abs(level ?? tall - 0.08)), (level ?? 0) < 0];
      if (!join) {
        // No higher than the steps up to it have room for between the sidewalk and those of the house
        const at = all.door?.at ?? 0.5;
        const part = parts?.find((p) => at > p.span[0] && at < p.span[1]);
        const [up, kind] = [part ? part.raise ?? 0.1 : all.raise, all.decks || all.portico ? 'porch' : all.entry ?? 'stoop'];
        const climb = all.foyer && up > 1.4 ? all.foyerSill ?? up * 0.42 : up;
        const space = browAt(brow, at * whole - middle) - (D - (part?.back ?? 0)) - (kind === 'none' ? 0.3 : depth[kind]) - 0.2;
        const fits = (h: number): boolean => space - (kind !== 'none' && wantStairs === 'front' ? Math.round(Math.max(0.19, climb - (pit ? h : 0)) / 0.19) * 0.265 : 0) > Math.round(h / 0.19) * 0.28;
        if (!(kind === 'none' && all.lowDoors) && banked(at * whole - middle)) {
          const most = fill;
          while (fill > 0.2 && !fits(fill)) fill -= 0.05;
          const beside = Math.min(most, up * 0.5);
          if (fill < beside - 0.12 && beside > 0.25 && kind !== 'none' && wantStairs === 'front') [fill, sunken] = [beside, true];
        }
        if (fill < 0.2) fill = 0;
        all = { ...all, yardWall: [stuff, tall, sunken ? -fill : fill, pillars] };
      }
    }
    pit ||= sunken;
    const rise = brow && fill && !pit && banked(0) ? ground(0, browAt(brow, 0)) + fill - ground(0, D + 1) : 0;
    const front = ground(0, D + 1) + (rise > 0.05 ? rise : 0);
    const corners = [ground(-W, D), ground(W, D), ground(-W, -D), ground(W, -D)];
    this.y0 = front;
    const low = join?.on ? join.level! - front - 0.05 : Math.min(...corners) - front - 0.35;
    const high = Math.max(...corners) - front;
    // On a hillside the back of a house is dug into the slope, up to about the windowsills
    const dug = Math.min(1.25, Math.max(0, high - 0.9) * 0.55);
    const lifted = Math.max(spec.raise, high + 0.15 - dug);
    // A photo tells how high it is in front. There the house goes as deep into the slope as it has to, as long as the slope stays below its roof
    const raise = join?.level !== undefined ? join.level - front : 'at' in spec ? Math.min(lifted, Math.max(spec.raise, Math.max(corners[0], corners[1]) - front + 0.15, high + 0.7 - FLOOR * Math.max(1, spec.floors - (inRoof(spec.type) ? 1 : 0)))) : lifted;
    const sunk = raise < lifted - 0.01;
    /** Height of the yard that a wall at the sidewalk holds up: level with the top of that, unless the ground at the house is higher or its floor too low. */
    const sod = (x: number, z: number): number => {
      const zw = browAt(brow!, x);
      const [out, by] = [ground(x, zw) + fill - front, ground(x, D) - front];
      return out + (Math.max(by, Math.min(out, pit ? raise - 0.3 : raise - 0.05)) - out) * Math.max(0, Math.min(1, (zw - z) / (zw - D)));
    };
    const lawn = brow && fill ? (x: number, z: number): number | null => (banked(x) && Math.abs(x) < W + 0.3 && z < browAt(brow, x) - 0.02 && !(sunken && [spec.door?.at ?? 0.5, spec.door2?.at ?? 9].some((at) => Math.abs(x - at * W) < 1.3)) ? Math.max(sod(x, z), ground(x, z) - front) : null) : null;
    if (raise > 2.35 && spec.garage === undefined && !spec.lower && spec.base !== 'posts' && !parts && !join && !spec.lowDoors) {
      // What shows below it in front is a lower level, with a garage where there is room for one
      const side = (spec.door?.at ?? 0.5) > 0 ? -1 : 1;
      spec = f.halfW > 2.9 && rand(seed ^ 0x5a1e)() < 0.55 ? { ...spec, garage: side * 0.48 } : { ...spec, lower: f.halfW > 3.4 ? `2@${side * 0.55}` : `1@${side * 0.5}` };
    }

    const wall = rgb(spec.wall);
    const upper = spec.wall2 ? rgb(spec.wall2) : wall;
    const trim = rgb(spec.trim ?? WHITE);
    const roof = rgb(spec.roof ?? '#5b5c60');
    const porchRoof = spec.deckRoof ? rgb(spec.deckRoof) : roof;
    const shut = spec.shutters ? rgb(spec.shutters) : null;
    const body = this.bodyOf(spec);
    const gambrel = inRoof(spec.type);
    const wallFloors = gambrel ? Math.max(1, spec.floors - 1) : spec.floors;
    const eave = raise + wallFloors * FLOOR + 0.12;
    const uneven = unevenRoof(spec, W, D, eave);
    /** Where walls and what hangs on them end on each side. */
    const edgeOf = (s: number): number => (uneven && spec.type === 'gable' ? uneven.edge(s) : eave);
    if (!join) this.corners = [[-W + 0.1, D], [W - 0.1, D], [W - 0.1, -D], [-W + 0.1, -D]].map(([x, z]) => this.at([x, edgeOf(Math.sign(x)) - 0.38, z + Math.sign(z) * 0.03]));

    // ---- lower parts, each on its own piece of ground, and what of them covers the sides of this one: from where to where, and how high
    const bays: Bay[] = [];
    const walks: Walk[] = [];
    const edges: Bay[] = [];
    const beside: Partial<Record<'l' | 'r', Bay>> = {};
    let steps: Built | null = null;
    for (const [i, part] of (parts ?? []).entries()) {
      const [a, b] = part.span;
      const back = part.back ?? 0;
      const x = ((a + b) / 2) * whole - middle;
      const side = x > 0 ? -1 : 1;
      const own = { ...f, halfW: ((b - a) / 2) * whole, halfD: D - back / 2, cx: f.cx + f.rx * x - (f.nx * back) / 2, cz: f.cz + f.rz * x - (f.nz * back) / 2 };
      const slanted = spec.type === 'hip' || spec.type === 'gable';
      const built = this.build(own, partSpec(all, part), site, seed + 101 * (i + 1), {
        side, eave: slanted ? front + eave : Infinity, pitch: spec.pitch ?? (spec.type === 'hip' ? 0.52 : 0.72), ahead: -back, behind: behind + back,
        walls: front + edgeOf(-side), peak: spec.type === 'side' ? front + (uneven?.top ?? eave + D * (spec.pitch ?? 0.6)) : Infinity,
        rim: [-1, 1].map((s) => whole + s * ((frame.cx - f.cx) * f.rx + (frame.cz - f.cz) * f.rz) + (frame.halfW - whole) - s * x) as V2,
      });
      edges.push(...built.edges.map(([p, q, z]): Bay => [p + x, q + x, z - back / 2]));
      bays.push(...built.bays.map(([p, q, z]): Bay => [p + x, q + x, z - back / 2]));
      walks.push(...built.walks.map(([p, z, low]): Walk => [p + x, z - back / 2, low]));
      if (built.openZ !== null && onlySecond(all, a, b)) walks.push([built.doorX + x, built.openZ - back / 2]);
      else if (built.openZ !== null) steps = { ...built, doorX: built.doorX + x, openZ: built.openZ - back / 2 };
      beside[side > 0 ? 'l' : 'r'] = [-D, D - back, built.top - front];
    }
    let crown = 0;
    if (rear) {
      const [a, b] = rear.span;
      const [x, long] = [((a + b) / 2) * W, rest || D * 2 - front0];
      const own = { ...f, halfW: ((b - a) / 2) * W, halfD: long / 2, cx: f.cx + f.rx * x + f.nx * (D - front0 - long / 2), cz: f.cz + f.rz * x + f.nz * (D - front0 - long / 2) };
      const lift = spec.behind ? (rear.raise ?? spec.raise) - spec.raise : wallFloors * FLOOR + 0.12 + (spec.type === 'mansard' ? 2.6 : spec.type === 'flat' ? 0.2 : 0);
      crown = this.build(own, rearSpec(spec, rear, !spec.behind), site, seed + 707, { side: 0, level: front + raise + lift, on: !spec.behind, eave: Infinity, pitch: 0.72, ahead: 0, behind: behind + front0, walls: Infinity, peak: Infinity }).top - front;
      this.f = f;
      this.y0 = front;
      // The underside of a floor on top that is wider than the house
      const y = raise + lift - 0.02;
      if (spec.above && (a < -1.01 || b > 1.01)) this.panel('solid', [a * W, y, -D], [b * W, y, -D], [b * W, y, D - front0], [a * W, y, D - front0], rgb(spec.trim ?? WHITE, 0.85));
    }
    this.f = f;
    this.y0 = front;
    this.lawn = lawn;
    const [paint1, ...on] = (spec.frames ?? '').split(' ');
    const list = on.filter((e) => e !== 'door').join(' ');
    this.frames = paint1 && !list ? rgb(paint1) : null;
    this.framesOn = list ? { list, color: rgb(paint1) } : null;
    /** Frames of the front doors. */
    const casing = on.includes('door') ? rgb(paint1) : trim;

    // A raised ranch hangs its main floor over the lower level, with the door on a landing between the two
    const foyer = spec.foyer && raise > (spec.foyerSill === undefined ? 1.4 : 0.5) && W > 2.6 ? spec.foyer : undefined;
    const jut = (foyer || spec.lower || spec.lowDoors) && raise > 1.4 ? 0.32 : 0;
    const door = spec.door ?? { at: 0.5 };
    const inside = (at: number): number => Math.max(-W + (foyer ? 1.15 : 0.7), Math.min(W - (foyer ? 1.15 : 0.7), at * W));
    const doorX = inside(door.at);
    const sill = foyer ? (spec.foyerSill === undefined ? raise * 0.42 : Math.min(raise, spec.foyerSill + Math.max(-0.4, Math.min(0.6, this.sodAt(doorX, D + 0.7))))) : raise;
    /** How far the recess of a foyer goes back, or the wall below the living floor. */
    const nook = foyer && !jut ? 0.32 : jut;
    // A second door shares the steps when they would touch
    const second = spec.door2 ? inside(spec.door2.at) : null;
    const apart = second === null ? 0 : Math.abs(second - doorX);
    const shared = apart < 2.4 ? apart : 0;
    /** Middles of the steps to the front doors. */
    const gates = second === null ? [doorX] : shared ? [(doorX + second) / 2] : [doorX, second];
    const wells: V2[] = foyer ? gates.map((x) => [x - shared / 2 - 1.02, x + shared / 2 + 1.02]) : [];
    const wellAt = (x: number, r = 0): V2 | undefined => wells.find(([a, b]) => x > a - r && x < b + r);
    const stairRun = Math.round((lawn ? Math.max(0.19, sill - (lawn(doorX, D + depth[entry] + 0.4) ?? 0)) : sill) / 0.19) * 0.265;

    if (spec.wing) this.shopWing(W, D + Math.max(0, frame.halfD - f.halfD) * (spec.size ? 0 : 2), spec.wing[0], low, rgb(spec.wing[1]));

    const world = (x: number, z: number): [number, number] => [f.cx + f.rx * x + f.nx * z, f.cz + f.rz * x + f.nz * z];
    const free = (x: number, z: number, r: number): boolean => !site.blocked(...world(x, z), r) && site.curb(...world(x, z)) > 2;
    /** The door in a side wall: which side, how high, the front edge of its landing, where its steps end, and whether there is room for them. */
    let aisle: { s: 1 | -1; y: number; z: number; end: number; open: boolean; at?: number; out?: boolean } | null = null;
    if (doorAside(spec)) {
      const [which, back = -1] = spec.sideDoor!;
      const s = which === 'left' ? -1 : 1;
      // The part that has the door, or the nearest one that stands that far out: from where to where, and its front
      const ahead: Bay[] = [
        ...(spec.fore && spec.fore[4] !== 0 ? [[spec.fore[0] * W, spec.fore[1] * W, D + spec.fore[2]] as Bay] : []),
        ...(spec.gables ?? []).flatMap(([at, half, , , out]): Bay[] => (out ? [[(at - half) * W, (at + half) * W, D + out]] : [])),
        ...(parts ?? []).flatMap((p): Bay[] => ((p.back ?? 0) < 0 ? [[p.span[0] * whole - middle, p.span[1] * whole - middle, D - p.back!]] : [])),
      ];
      const x = (all.door?.at ?? 0) * whole - middle;
      const far = ([a, b]: Bay): number => Math.max(0, a - x, x - b);
      const part = ahead.sort((p, q) => far(p) - far(q))[0] ?? [-W, W, D];
      const at = s < 0 ? Math.max(-whole - middle, part[0]) : Math.min(whole - middle, part[1]);
      const run = Math.round(raise / 0.19) * 0.265;
      const edge = frame.halfW + s * ((frame.cx - f.cx) * f.rx + (frame.cz - f.cz) * f.rz) + 0.15;
      // The outline on the map takes this corner in, so only what is outside of that can be in the way of others
      const clear = (x: number, z: number): boolean => site.curb(...world(x, z)) > 2 && !(Math.abs(x) + 0.5 > edge && site.blocked(...world(s * Math.max(Math.abs(x), edge + 0.5), z), 0.5));
      const z = Math.max(Math.min(part[2], D + 1.2), Math.min(part[2], D - back + 0.6));
      const porch = entry === 'porch' && spec.decks && at + s * 0.3 > spec.decks[0] * W && at + s * 0.3 < spec.decks[1] * W;
      const way = porch ? [] : [spec.stairs === which, spec.stairs !== which].map((e): [boolean, number] => [e, e ? z : Math.min(z, D + room - 0.3 - run)])
        .filter(([e, z]) => z > D + 0.5 && [[0.6, z - 0.7], ...(e ? [[1.2 + run, z - 0.6]] : [[0.6, z + run / 2], [0.6, z + run]])].every(([u, v]) => clear(at + s * u, v)));
      aisle = { s, y: raise, z: way[0]?.[1] ?? z, end: way[0] && !way[0][0] ? way[0][1] + run : z - 0.6, open: way.length > 0, at, out: way[0]?.[0] };
    } else if (spec.sideDoor && join?.side !== (spec.sideDoor[0] === 'left' ? -1 : 1)) {
      const [which, back = 2.5, floor = 0] = spec.sideDoor;
      const [s, y] = [which === 'left' ? -1 : 1, raise + floor * FLOOR] as [1 | -1, number];
      const run = Math.round(y / 0.19) * 0.265;
      const z = Math.max(1.3 - D, Math.min(D - back, D + room - 0.3 - run));
      // On the ground, in the level below the living floor
      if (floor < 0) aisle = { s, y: Math.max(low, Math.min(raise - 2.1, this.yardAt(s * (W + 0.3), z - 0.6))) + 0.03, z, end: z, open: false };
      else aisle = { s, y, z, end: z + run, open: [z - 0.7, z + run / 2, z + run].map((e) => free(s * (W + 0.6), e, 0.5)).every(Boolean) };
    }
    /** How far the front stands forward at a spot. */
    const aheadAt = (x: number): number => Math.max(spec.fore && spec.fore[4] !== 0 && x > spec.fore[0] * W && x < spec.fore[1] * W ? spec.fore[2] : 0, ...(spec.gables ?? []).map(([at, half, , , out]) => (out && Math.abs(x - at * W) < half * W ? out : 0)));
    // A porch with its door in a part that stands forward is in front of that part, or if it is wider reaches out past it
    const step = entry === 'porch' && spec.decks && !spec.deckIn ? aheadAt(doorX) : 0;
    let porchWall = D;
    if (step > 0.05) {
      const [a, b] = [Math.max(-W, spec.decks![0] * W), Math.min(W, spec.decks![1] * W)];
      if ([a + 0.2, b - 0.2].every((x) => Math.abs(aheadAt(x) - step) < 0.05)) porchWall = D + step;
      depth.porch = Math.min(Math.max(step + 0.85, room - 0.4), porchWall > D ? step + depth.porch : Math.max(depth.porch, step + 1.25));
    }
    /** A deck on a wall of its own: from where to where, and how far out. */
    const terrace: Bay | null = entry === 'porch' && spec.decks && !spec.deckIn && onWall(spec) ? [Math.max(-W, spec.decks[0] * W), Math.min(W, spec.decks[1] * W), D + depth.porch] : null;

    /**
     * The porch along a side wall: its side, from where to where it goes (the front end first), how wide it is, its floors with a roof, the height of
     * its floor, whether it goes on from the porch in front, and where its steps leave it.
     */
    let along: { s: -1 | 1; near: number; far: number; out: number; floors: number; y: number; joined: boolean; steps: 'front' | 'back' | 'out' | 'none'; foot: V2 | null } | null = null;
    if (spec.sidePorch && join?.side !== (spec.sidePorch[0] === 'left' ? -1 : 1)) {
      const [which, from, to, roofed, wide = 1.8, way, level = 0] = spec.sidePorch;
      const s = which === 'left' ? -1 : 1;
      const reaches = spec.decks && (s < 0 ? spec.decks[0] < -0.96 : spec.decks[1] > 0.96);
      const joined = from <= 0.05 && level === 0 && entry === 'porch' && !!reaches && !spec.deckIn;
      const [near, far] = [joined ? D + depth.porch : D - from, Math.max(-D - 3, D - to)];
      // The outline on the map may take it in, so only what is outside of that can be in the way of others
      const edge = frame.halfW + s * ((frame.cx - f.cx) * f.rx + (frame.cz - f.cz) * f.rz) + 0.15;
      const open = (x: number, z: number, r: number): boolean => {
        const [curb, hit] = [site.curb(...world(x, z)), site.blocked(...world(s * Math.max(Math.abs(x), edge + r), z), r)];
        return curb > 1.2 && !(hit && Math.abs(x) + r > edge);
      };
      let out = wide;
      const spots = Array.from({ length: 5 }, (_, i) => near - 0.3 + ((far - near + 0.6) * i) / 4);
      while (out > 0.85 && !spots.every((z) => open(s * (W + out), z, 0.15))) out -= 0.3;
      if (out > 0.85 && near - far > 0.8) {
        const y = raise + level * FLOOR;
        const run = Math.round(y / 0.19) * 0.265 + 0.3;
        const spot = { front: [s * (W + out - 0.62), near + run], back: [s * (W + out - 0.62), far - run], out: [s * (W + out + run), (near + far) / 2] } as const;
        const want = way ?? (joined ? 'none' : 'front');
        const order = want === 'none' ? [] : [want, ...(['front', 'back', 'out'] as const).filter((e) => e !== want && !joined)];
        const steps = order.find((e) => open(spot[e][0], spot[e][1], 0.3) && (e !== 'front' || near + run < D + room - 0.2)) ?? 'none';
        along = { s, near, far, out, floors: Math.max(0, Math.min(roofed, wallFloors - level)), y, joined, steps, foot: steps === 'none' ? null : [...spot[steps]] };
        // Its door: the one given for this side, or one in the middle
        if (aisle && aisle.s === s && Math.abs(aisle.y - y) < 0.1) {
          const z = D - (spec.sideDoor![1] ?? 2.5);
          if (z - 0.6 < near && z - 0.6 > far) aisle = { ...aisle, z, end: z, open: false };
        } else if (!spec.sideDoor && !joined) aisle = { s, y, z: Math.max(0.7 - D, Math.min(D - 0.7, (near + far) / 2)) + 0.6, end: 0, open: false };
      }
    }

    /** Bays and box windows in the side walls, where there is room for them: the side, their middle, half their width, shape and floors. */
    const oriels = (spec.sideBays ?? []).flatMap(([which, back, shape, to, from, wide]): { s: -1 | 1; z: number; w: number; shape: 'bay' | 'turret' | 'box'; from: number; to: number }[] => {
      const s = which === 'left' ? -1 : 1;
      if (join?.side === s) return [];
      const [kind, w] = [shape ?? 'bay', shape === 'box' ? 1.15 : Math.min((wide ?? 3) / 2, D - 0.3)];
      const z = Math.max(w + 0.15 - D, Math.min(D - w - 0.15, D - back));
      const [low, top] = [Math.min(from ?? 0, wallFloors - 1), Math.min(wallFloors, to ?? (kind === 'box' ? (from ?? 0) + 1 : kind === 'turret' ? 9 : 1))];
      // The outline on the map may take it in, so only what is outside of that can be in the way of others
      const [out, edge] = [kind === 'box' ? 0.6 : w * 0.62 + 0.3, frame.halfW + s * ((frame.cx - f.cx) * f.rx + (frame.cz - f.cz) * f.rz) + 0.15];
      const open = [-0.6, 0.6].every((e) => {
        const [curb, hit] = [site.curb(...world(s * (W + out), z + e * w)), site.blocked(...world(s * Math.max(W + out, edge + 0.15), z + e * w), 0.15)];
        // One that hangs above the ground floor may do so over the edge of a sidewalk
        return curb > (low ? 0.4 : 1) && !(hit && W + out > edge);
      });
      return open && low < top ? [{ s, z, w, shape: kind, from: low, to: top }] : [];
    });

    /** How far from the middle of the front the outline on the map ends on a side. */
    const rim = (s: number): number => (join?.rim ? join.rim[s < 0 ? 0 : 1] : frame.halfW + s * ((frame.cx - f.cx) * f.rx + (frame.cz - f.cz) * f.rz));
    /** Closed rooms outside of the side walls: the side, their front and back end, width, height of the floor, and whether their steps have room. */
    const annexes = (spec.sideRooms ?? []).flatMap(([which, from, to, wide, lid, way, panes, floor, stand, tall]): { s: -1 | 1; za: number; zb: number; out: number; y: number; lid: string; way: string; panes: string; stand?: string | null; run: number; more: number }[] => {
      const s = which === 'left' ? -1 : 1;
      if (join?.side === s) return [];
      const [za, zb] = [D - from, Math.max(D - to, -D - 3)];
      // The outline on the map may take them in, so only what is outside of that can be in the way of others
      const edge = Math.max(W, rim(s)) + 0.15;
      const open = (x: number, z: number, r: number): boolean => {
        const [curb, hit] = [site.curb(...world(x, z)), site.blocked(...world(s * Math.max(Math.abs(x), edge + r), z), r)];
        return curb > 1.2 && !(hit && Math.abs(x) + r > edge);
      };
      let out = wide ?? 1.7;
      while (out > 0.95 && ![za - 0.1, (za + zb) / 2, zb + 0.1].every((z) => open(s * (W + out), z, 0.15))) out -= 0.15;
      if (out < 0.95 || za - zb < 0.7) return [];
      const soil = Math.min(...[za, zb].map((z) => this.yardAt(s * (W + out * 0.6), z)));
      const y = (floor ?? 0) < 0 ? Math.max(low, Math.min(raise - 1.9, soil)) + 0.08 : raise + (floor ?? 0) * FLOOR;
      const run = y - this.yardAt(s * (W + out / 2), za + 0.5) > 0.2 ? Math.max(1, Math.round(y / 0.19)) * 0.265 + 0.35 : 0;
      // Without room for the steps in front it opens to the side, or not at all
      const spot = { front: [s * (W + out / 2), za + run], side: [s * (W + out + run), (za + zb) / 2] } as const;
      const order = way === 'none' ? [] : way === 'side' ? (['side', 'front'] as const) : (['front', 'side'] as const);
      return [{ s, za, zb, out, y, lid: lid ?? 'flat', way: order.find((e) => open(spot[e][0], spot[e][1], 0.3)) ?? 'none', panes: panes ?? (way === 'none' || way === 'side' ? '1/1' : '1'), stand, run, more: (tall ?? 1) - 1 }];
    });

    // ---- where the front stands: from left to right, how far out it is below the living floor, on that floor and above it, where that is not D
    const cuts: [number, number, (number | null)?, (number | null)?, (number | null)?][] = [];
    const flush = (kind: Skin): number => (hangs(kind) ? D : D - jut);
    if (jut && spec.panels) {
      const plain = flush(spec.skin === 'brick' || (spec.facing && !spec.facing[2] && spec.facing[0] !== 'stucco') ? 'brick' : 'siding');
      cuts.push([-W, W, null, plain, plain]);
      for (const [a, b, kind, , from = 0, to = 9] of spec.panels) if (from <= 0 && (to === 'gable' || to >= 1)) cuts.push([a * W, b * W, null, flush(kind), flush(kind)]);
    }
    /** The part in front of the rest, and how high it is. */
    const fore = spec.fore && { x0: Math.max(-W, spec.fore[0] * W), x1: Math.min(W, spec.fore[1] * W), z: D + spec.fore[2], roof: spec.fore[3], top: spec.fore[4] === 0 ? raise - 0.15 : spec.fore[4] === 1 && wallFloors > 1 ? raise + FLOOR + 0.1 : eave };
    // Where it is only a step its siding hangs over the lower level
    const cellar = fore && fore.top < raise ? fore : null;
    if (cellar) cuts.push([cellar.x0, cellar.x1, cellar.z, null, null]);
    else if (fore) cuts.push([fore.x0, fore.x1, fore.z - D < 0.75 && raise > 1.4 && hangs(this.skinAt(spec, (fore.x0 + fore.x1) / 2, raise + 0.2, raise)[0]) ? null : fore.z, fore.z, fore.top < eave ? null : fore.z]);
    // The upper floors end where the outline does, and the living floor stands back under them
    const lean = spec.overhang && wallFloors > 1 && !spec.deckIn && !(spec.decks && spec.decks[2] > 1) ? spec.overhang : null;
    if (lean) cuts.push([(lean[1] ?? -1) * W, (lean[2] ?? 1) * W, D - lean[0] - jut, D - lean[0], null]);
    for (const [at, half, , , out] of spec.gables ?? []) if (out) {
      const lap = hangs(this.skinAt(spec, at * W, raise + 0.2, raise)[0]) ? jut : 0;
      cuts.push([(at - half) * W, (at + half) * W, D + out - lap, D + out, D + out]);
    }
    if (spec.inset) {
      const [a, b, back] = spec.inset;
      cuts.push([a * W, b * W, D - back - jut, D - back, D - back]);
      // Brick stands flush with the lower level there too
      if (jut) for (const [p, q, kind, , from = 0, to = 9] of spec.panels ?? []) if (!hangs(kind) && from <= 0 && (to === 'gable' || to >= 1) && q > a && p < b) cuts.push([Math.max(a, p) * W, Math.min(b, q) * W, null, flush(kind) - back, flush(kind) - back]);
      if (jut) for (const [p, q, kind, , from = 0, to = 9] of spec.panels ?? []) if (hangs(kind) && from < 0 && q > a && p < b && (to === 'gable' || to > 0)) cuts.push([Math.max(a, p) * W, Math.min(b, q) * W, null, D - jut - back, D - jut - back]);
    }
    /** The wall that the recess of a foyer is in, further back in a part of the front that stands back. */
    const D0 = spec.inset && doorX > spec.inset[0] * W && doorX < spec.inset[1] * W ? D - spec.inset[2] : D;
    const pits = wells.map((well): (typeof cuts)[number] => [...well, D0 - nook, D0 - nook]);
    cuts.push(...pits);
    /** The deck on a wall, where no part of the house stands further out than that. */
    const shelf0 = terrace && ([terrace[0], terrace[1], terrace[2], null, null] as [number, number, number, null, null]);
    if (shelf0) cuts.push(shelf0);
    // A carport is as deep as a car is long, with a room behind it where the house is deeper
    const port: Bay | null = spec.carport ? [Math.max(-W, spec.carport[0] * W), Math.min(W, spec.carport[1] * W), Math.max(-D + 0.6, D - 5.6)] : null;
    if (port) cuts.push([port[0], port[1], port[2], port[2]]);
    const all1 = (spec.balconies ?? []).map(([a, b, floor, out = 0.9, up]) => ({ x0: Math.max(-W, a * W), x1: Math.min(W, b * W), floor, out: Math.min(out, room), up }));
    const balconies = all1.flatMap((e) => (typeof e.floor === 'number' && e.floor < wallFloors ? [{ ...e, floor: e.floor }] : []));
    const nooks = balconies.filter((e) => e.out < 0);
    for (const e of nooks) cuts.push([e.x0, e.x1, null, e.floor ? null : D + e.out, D + e.out]);
    /** Depth of the front at a spot: 0 for below the living floor, 1 for that floor, 2 for those above. */
    const wallAt = (x: number, level: 0 | 1 | 2 = 1): number => {
      let z = level ? D : D - jut;
      for (const c of cuts) if (x > c[0] && x < c[1]) z = c === shelf0 && !level ? Math.max(z, c[2]!) : c[2 + level] ?? z;
      return z;
    };
    /** Depth of the wall that goes on over the recess of a foyer: where it would be without that. */
    const overWell = (x: number): number => cuts.reduce((z, c) => (x > c[0] && x < c[1] && !pits.includes(c) ? c[3] ?? z : z), D);
    // A porch inside the front: from its wall to the edge of its floor
    let inner: V2 | null = null;
    if (spec.deckIn && spec.decks) {
      const [a, b, floors] = spec.decks;
      const edge = wallAt(((a + b) / 2) * W);
      // At the joint with a part that stands back a little, its wall is in line with that one
      const next = a < -0.95 ? beside.l : b > 0.95 ? beside.r : undefined;
      inner = [edge > D + 0.9 ? D : next && next[1] < D - 0.8 && next[1] > D - 2.6 ? next[1] : edge - (spec.deckOut ?? 1.9), edge];
      // One on a wall of its own has that in line with its edge
      cuts.push([a * W, b * W, onWall(spec) ? edge - 0.02 : inner[0], inner[0], floors > 1 ? inner[0] : null]);
    }
    /** Rows of columns in front of the house: from where to where, their front, what is over them, their places, looks, and whether the roof of the house reaches out to them. */
    const rowsOf = (spec.columns ?? []).flatMap(([a, b, out, lid = null, many, look, foot, gable]) => {
      const [x0, x1] = [Math.max(-W, a * W), Math.min(W, b * W)];
      const spots = [x0 + 0.15, (x0 + x1) / 2, x1 - 0.15];
      const wall = Math.max(...spots.map((x) => wallAt(x)));
      const z = Math.min(wall + out, D + Math.min(...spots.map(reach)) - 0.35);
      if (z < wall + 0.35) return [];
      const n = Math.max(2, typeof many === 'number' ? many : Math.round((x1 - x0) / 3) + 1);
      const half = (Number(look?.split(' ').find((t) => Number(t) > 0)) || 0.26) / 2 + 0.03;
      const at = Array.isArray(many) ? many.map((e) => Math.max(-W + half, Math.min(W - half, e * W))) : Array.from({ length: n }, (_, i) => {
        // Beside the steps to a door, not before them
        const [x, gap] = [x0 + half + ((x1 - x0 - half * 2) * i) / (n - 1), (spec.stepWidth ?? 1.5) / 2 + shared / 2 + half + 0.05];
        const gate = entry === 'none' || Math.abs(x - x0) < 0.5 || Math.abs(x - x1) < 0.5 ? undefined : gates.find((g) => Math.abs(x - g) < gap);
        return gate === undefined ? x : gate + (x < gate ? -gap : gap);
      });
      return [{ x0, x1, z, lid, at, look: look ?? 'square', foot, gable: gable ?? '', full: lid === null && a < -0.92 && b > 0.92 && z > D + 0.3 }];
    });
    /** How much further out than usual the roof of the house reaches, over columns along its whole front. */
    const eaves = Math.max(0, ...rowsOf.map((e) => (e.full ? e.z - 0.2 - D : 0)));
    /** Doors on the ground: their middle, foot and wall. One that is higher than the level below the living floor reaches up beside that, and the wall comes down to it. */
    const lows = (spec.lowDoors ?? []).map((one) => {
      const x = Math.max(-W + 0.75, Math.min(W - 0.75, one.at * W));
      const [below, on] = [wallAt(x, 0), wallAt(x)];
      const y = Math.max(low, this.yardAt(x, below + 0.4)) + 0.04;
      const tall = raise - y < (Math.abs(on - below) < 0.05 ? 2.1 : 1.8) && on > below - 0.05;
      return { one, x, y, tall, z: tall ? on : below };
    });
    for (const { x, z, tall } of lows) if (tall && wallAt(x, 0) < z - 0.01) cuts.push([x - 0.85, x + 0.85, z, null, null]);
    const line = (level: 0 | 1 | 2): [number, number, number][] => {
      const at = [...new Set([-W, ...cuts.flatMap((c) => [c[0], c[1]]), W])].filter((x) => x >= -W && x <= W).sort((p, q) => p - q);
      const out: [number, number, number][] = [];
      for (let i = 1; i < at.length; i++) {
        const last = out[out.length - 1];
        const z = wallAt((at[i - 1] + at[i]) / 2, level);
        // A deck on a wall of its own ends beside a room that stands as far out
        const joint = (level === 0 && terrace && last && last[2] === z && z === terrace[2] && (at[i - 1] === terrace[0] || at[i - 1] === terrace[1]))
          // So does a recess in a wall as far back as it is, where that goes on over it
          || (level === 1 && spec.foyerTop !== undefined && wells.some((well) => well.includes(at[i - 1])));
        if (last && !joint && (last[2] === z || at[i] - at[i - 1] < 0.05)) last[1] = at[i];
        else out.push([at[i - 1], at[i], z]);
      }
      return out;
    };
    const [foot, ground1, above] = [line(0), line(1), line(2)];
    /** The garage door in a side wall: which side, its middle, width, foot and top. */
    let sideDoor: { s: 1 | -1; z: number; w: number; y: number; top: number } | null = null;
    if (spec.sideGarage && join?.side !== (spec.sideGarage[0] === 'left' ? -1 : 1)) {
      const [which, back = 3, wide = 2.6] = spec.sideGarage;
      const [s, w] = [which === 'left' ? -1 : 1, Math.min(wide, D * 1.8)] as [1 | -1, number];
      const z = Math.max(w / 2 + 0.2 - D, Math.min(D - w / 2 - 0.2, D - back));
      const y = Math.max(low, this.yardAt(s * (W + 0.3), z)) + 0.02;
      sideDoor = { s, z, w, y, top: Math.min(y + 2.15, raise - y > 1.9 ? raise - 0.12 : eave - 0.45) };
    }
    /** Whether nothing can hang on a side wall at some place: another part stands there, or it is open. */
    const covered = (s: 'l' | 'r', z: number, y: number): boolean => {
      const [near, by] = [s === 'l' ? 0 : ground1.length - 1, beside[s]];
      if (aisle && aisle.s === (s === 'l' ? -1 : 1) && Math.abs(z - aisle.z + 0.6) < 1.2 && y > aisle.y - 1.4 && y < aisle.y + 2.4) return true;
      if (along && along.floors > 1 && along.s === (s === 'l' ? -1 : 1) && z < along.near + 0.5 && z > along.far - 0.5 && y > along.y + FLOOR && y < along.y + along.floors * FLOOR) return true;
      if (nick && nick.s === (s === 'l' ? -1 : 1) && z > nick.z - nick.c - 0.55) return true;
      if (oriels.some((e) => e.s === (s === 'l' ? -1 : 1) && Math.abs(z - e.z) < e.w + 0.5 && y < raise + e.to * FLOOR && y > raise + e.from * FLOOR - (e.from ? 0.3 : 1.5))) return true;
      if (nooks.some((e) => (s === 'l' ? e.x0 < 0.1 - W : e.x1 > W - 0.1) && y > raise + e.floor * FLOOR && z > D + e.out - 0.6)) return true;
      if (sideDoor && sideDoor.s === (s === 'l' ? -1 : 1) && Math.abs(z - sideDoor.z) < sideDoor.w / 2 + 0.6 && y < sideDoor.top + 0.1) return true;
      if (stacks.some(([at, back, , wide = 1.35]) => Math.abs(at) > 0.98 && at > 0 === (s === 'r') && Math.abs(z - D + back) < wide / 2 + 0.325)) return true;
      if (annexes.some((e) => e.s === (s === 'l' ? -1 : 1) && z > e.zb - 0.6 && z < e.za + 0.6 && y > e.y - 1.4 && y < e.y + 2.9 + e.more * FLOOR)) return true;
      if (sunk && this.yardAt((s === 'l' ? -1 : 1) * (W + 0.1), z) > y + 0.2) return true;
      return !!((join && join.side === (s === 'l' ? -1 : 1)) || (by && z > by[0] - 0.6 && z < by[1] + 0.6 && y < by[2]) || (y < raise + FLOOR && z > Math.min(ground1[near][2], D - jut) - 0.6 && ground1[near][2] < D - 0.5));
    };
    const stacks = [spec.chimney, spec.chimney2].filter((c) => Array.isArray(c));
    /** The corner that is cut off. */
    const nick = spec.corner && join?.side !== (spec.corner[0] === 'left' ? -1 : 1) ? { s: spec.corner[0] === 'left' ? -1 : 1, c: Math.min(spec.corner[1], W, D), z: wallAt((spec.corner[0] === 'left' ? -1 : 1) * (W - 0.1)), what: spec.corner[2] ?? '1' } : null;
    if (nick) this.cutters.push((q) => W + nick.z - nick.c - nick.s * q[0] - q[2]);
    // Doors on the ground: the wall comes down to it beside them, and to the corner if that is near
    const garages = [spec.garage ?? []].flat();
    const gw = Math.min(spec.garageWidth ?? 2.6, W * (spec.garageWidth ? 1.85 : 1.1), ...garages.flatMap((a) => garages.map((b) => (a === b ? 9 : Math.abs(a - b) * W - 0.3))));
    const onGround = garages.length > 0 && raise <= 2;
    let panels: Panel[] | undefined = onGround
      ? [...garages.map((at): Panel => {
        const [a, b] = [at * W - gw / 2 - 0.35, at * W + gw / 2 + 0.35];
        return [(a < 1.3 - W ? -W : a) / W, (b > W - 1.3 ? W : b) / W, ...this.skinAt(spec, at * W, raise + 0.2, raise), -1, 0];
      }), ...(spec.panels ?? [])]
      : spec.panels;
    if (jut && lows.some((e) => e.tall)) panels = [...(panels ?? []), ...lows.filter((e) => e.tall && hangs(this.skinAt(spec, e.x, raise + 0.2, raise)[0])).map((e): Panel => [(e.x - 0.85) / W, (e.x + 0.85) / W, ...this.skinAt(spec, e.x, raise + 0.2, raise), -1, 0])];

    // ---- base
    const [base, baseTone] = (spec.base ?? 'concrete').split(' ');
    const brickTone = base === 'brick' && baseTone ? baseTone : '#8d4f3e';
    /** A wall below the living floor, made of what the base is or `of` says. */
    let plinth: (x0: number, z0: number, x1: number, z1: number, low: number, raise: number, of?: string) => void = () => {};
    if (base === 'posts') {
      const wood = rgb('#a07c52');
      for (const x of [-W + 0.15, 0, W - 0.15]) for (const z of [D - 0.15, -D + 0.15]) this.box(x - 0.09, low, z - 0.09, x + 0.09, raise - 0.05, z + 0.09, wood, 'tb');
      this.box(-W, raise - 0.25, -D, W, raise, D, trim, 't');
    } else {
      const last = foot.length - 1;
      const ring: [number, number, number, number][] = [
        ...foot.map(([x0, x1, z]): [number, number, number, number] => [x0, z, x1, z]), ...foot.slice(1).map(([x, , z], i): [number, number, number, number] => [x, foot[i][2], x, z]),
        [W, foot[last][2], W, -D], [W, -D, -W, -D], [-W, -D, -W, foot[0][2]],
      ];
      plinth = (x0, z0, x1, z1, low, raise, of): void => {
        if (spec.baseFoot && !of && low < spec.baseFoot[0] - 0.02) {
          const top = Math.min(raise, spec.baseFoot[0]);
          plinth(x0, z0, x1, z1, low, top, spec.baseFoot[1] ?? 'concrete');
          if (top > raise - 0.02) return;
          low = top;
        }
        const [base, baseTone] = (of ?? spec.base ?? 'concrete').split(' ');
        const brickTone = base === 'brick' && baseTone ? baseTone : '#8d4f3e';
        if (isOpen(base)) {
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.6));
          const p = (i: number, y: number): V3 => [x0 + ((x1 - x0) * i) / n, y, z0 + ((z1 - z0) * i) / n];
          for (let i = 0; i < n; i++) this.mesh(of ?? spec.base, p(i, low), p(i + 1, low), p(i + 1, raise), p(i, raise), rgb(spec.deckColor ?? WHITE));
        } else if (base === 'stone') this.skin('stone', x0, z0, x1, z1, low, raise, rgb(baseTone ?? STEPS.stone));
        else if (base === 'wall') this.side(body, x0, z0, x1, z1, low, raise, wall);
        else if (base === 'brick') this.side(this.brick, x0, z0, x1, z1, low, raise, rgb(brickTone));
        else {
          const tone = base.startsWith('#') ? rgb(base) : base === 'block' ? rgb(baseTone ?? '#b8ab97') : rgb(baseTone ?? '#a9a69f');
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.4));
          for (let i = 0; i < n; i++) {
            const p = (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
            const [a, c] = [p(i / n), p((i + 1) / n)];
            this.panel(base === 'block' ? 'block' : 'footing', [a[0], low, a[1]], [c[0], low, c[1]], [c[0], raise, c[1]], [a[0], raise, a[1]], tone, i % 2 === 1);
          }
        }
      };
      ring.forEach(([x0, z0, x1, z1], i) => {
        if (inner && onWall(spec) && Math.abs(Math.max(z0, z1) - inner[1] + 0.02) < 0.001 && Math.min(x0, x1) > Math.max(-1, spec.decks![0]) * W - 0.01 && Math.max(x0, x1) < Math.min(1, spec.decks![1]) * W + 0.01 && (i <= 2 * last || !join?.side || i !== (join.side > 0 ? 2 * last + 1 : 2 * last + 3))) {
          // The wall below a porch inside the front, and at a corner behind it the side of the house
          const [of, top] = [spec.deckBase === 'base' ? undefined : spec.deckBase, raise - 0.2];
          if (i <= 2 * last || Math.min(z0, z1) > inner[0] - 0.1) return plinth(x0, z0, x1, z1, low, top, of);
          if (z0 > z1) [z0] = [inner[0], plinth(x0, z0, x1, inner[0], low, top, of)];
          else [z1] = [inner[0], plinth(x0, inner[0], x1, z1, low, top, of)];
        }
        if (cellar && Math.abs(Math.max(z0, z1) - cellar.z) < 0.01) {
          // A room in the lower level ends under its own roof, and its sides are made of what its front is
          const mid = (cellar.x0 + cellar.x1) / 2;
          if (i <= last) return this.paneled(panels, x0, x1, z0, low, cellar.top, raise, (a, b, y0, y1) => plinth(a, z0, b, z0, y0, y1));
          const on = [...(panels ?? [])].reverse().find((p) => p[0] * W < x0 + (x0 < mid ? 0.2 : -0.2) && p[1] * W > x0 + (x0 < mid ? 0.2 : -0.2) && (p[4] ?? 0) < 0);
          const beside = (za: number, zb: number): void => (on ? this.skin(on[2], x0, za, x1, zb, low, cellar.top, rgb(on[3])) : plinth(x0, za, x1, zb, low, cellar.top));
          if (i <= 2 * last) return beside(z0, z1);
          if (z0 > z1) [z0] = [D - jut, beside(z0, D - jut)];
          else [z1] = [D - jut, beside(D - jut, z1)];
        }
        if (spec.foreBase && fore && !cellar && Math.abs(Math.max(z0, z1) - fore.z) < 0.01 && Math.min(x0, x1) > fore.x0 - 0.01 && Math.max(x0, x1) < fore.x1 + 0.01) {
          // Behind lattice the front of the house goes on
          if (i <= last && isOpen(spec.foreBase)) plinth(x0, D - jut, x1, D - jut, low, raise);
          if (i <= 2 * last) return plinth(x0, z0, x1, z1, low, raise, spec.foreBase);
          if (z0 > z1) [z0] = [D - jut, plinth(x0, z0, x1, D - jut, low, raise, spec.foreBase)];
          else [z1] = [D - jut, plinth(x0, D - jut, x1, z1, low, raise, spec.foreBase)];
        }
        if (terrace && Math.abs(Math.max(z0, z1) - terrace[2]) < 0.01 && (i > last || ((x0 + x1) / 2 > terrace[0] && (x0 + x1) / 2 < terrace[1]))) {
          // The part of it in front of the house, and behind that at a corner the side of the house, or of the part of it that stands forward
          const [of, top] = [spec.deckBase === 'base' ? undefined : spec.deckBase, raise - 0.2];
          const own = D + aheadAt(x0 + (x0 > (terrace[0] + terrace[1]) / 2 ? -0.1 : 0.1));
          if (Math.abs(x1 - x0) > 0.01 || Math.min(z0, z1) > own - 1) return plinth(x0, z0, x1, z1, low, top, of);
          if (z0 > z1) [z0] = [own, plinth(x0, z0, x1, own, low, top, of)];
          else [z1] = [own, plinth(x0, own, x1, z1, low, top, of)];
        }
        if (i <= last) {
          // What the foot of the wall is made of goes on under the panels
          const foot = spec.baseFoot && panels ? Math.max(low, Math.min(raise, spec.baseFoot[0])) : low;
          if (foot > low) plinth(x0, z0, x1, z0, low, foot);
          this.paneled(panels, x0, x1, z0, foot, raise, raise, (a, b, y0, y1) => plinth(a, z0, b, z0, y0, y1));
        }
        else if (!join?.side || i !== (join.side > 0 ? 2 * last + 1 : 2 * last + 3)) plinth(x0, z0, x1, z1, low, raise);
        else if (join.ahead > 0) plinth(x0, i === 2 * last + 1 ? D : D - join.ahead, x1, i === 2 * last + 1 ? D - join.ahead : D, low, raise);
      });
      if (raise > 0.95 && !join?.on) for (const z of [D * 0.45, -D * 0.4]) for (const s of ['l', 'r'] as const) if (!covered(s, z, raise - 0.62)) this.hung(s, z, raise - 0.62, 0.8, 0.45, 'winSmall', trim, 0.03);
    }

    // ---- walls
    const split = raise + FLOOR + 0.1;
    const two = (spec.wall2 || foyer || port || spec.deckIn || nooks.length || fore || lean) && wallFloors > 1;
    const wellTop = wallFloors > 1 ? split : eave;
    /** Top of the recess of a foyer, where the wall may go on over it. */
    const wellLid = foyer && spec.foyerTop ? Math.min(wellTop, Math.max(sill + 2.25, sill + spec.foyerTop)) : wellTop;
    // Undersides of what hangs over: the living floor over the lower level, and the floor above over a recess
    for (const [x0, x1, z] of ground1) {
      const back = wallAt((x0 + x1) / 2, 0);
      if (z > back + 0.01) this.box(x0, raise - 0.1, back, x1, raise, z, trim, 'kt');
    }
    if (wallFloors > 1) for (const [x0, x1, z] of ground1) {
      const out = wallAt((x0 + x1) / 2, 2);
      if (out > z + 0.01 && !(wellLid < wellTop - 0.05 && wellAt((x0 + x1) / 2))) this.box(x0, wellTop - 0.1, z, x1, wellTop, out, trim, 'kt');
    }
    // Where a part of the house is higher than the rest, its inner wall shows over the roof of that, and it has a whole roof of its own unless that runs on into a slope
    const higher = join?.side ? front + eave - join.walls : 0;
    const runs = !!join && join.eave < Infinity && spec.type === 'side' && higher < join.pitch * 3.5;
    const bare = higher > 0.15 && !runs ? join!.walls - front - 0.3 : 0;
    const alone = higher > 0.3 && !runs;
    const walls = (y0: number, y1: number, c: Rgb): void => {
      const level = y0 >= wellTop - 0.01 ? 2 : 1;
      const pieces = level === 2 ? above : ground1;
      const last = pieces.length - 1;
      const inWell = ([x0, x1]: [number, number, number]): boolean => level === 1 && !!wellAt((x0 + x1) / 2);
      // It is dark under a roof that goes on five meters
      const shade = (x: number): number => (port && level === 1 && x > port[0] - 0.1 && x < port[1] + 0.1 ? 0.6 : 1);
      const face = (piece: [number, number, number]): void => {
        const [x0, x1, z] = piece;
        const k = shade((x0 + x1) / 2);
        this.paneled(panels, x0, x1, z, y0, y1, raise, (a, b, p, q) => {
          if (!inWell(piece)) this.frontSide(k < 1 ? { ...spec, facing: undefined } : spec, body, a, z, b, z, p, q, raise, k < 1 ? (c.map((v) => v * k) as Rgb) : c);
          else if (foyer === 'brick') this.side(this.brick, a, z, b, z, p, q, rgb(brickTone));
          else this.side(body, a, z, b, z, p, q, c);
        });
      };
      for (const piece of pieces) if (!inWell(piece)) face(piece);
      // The sides of what stands out or back are made of the same as the part further out
      for (let i = 0; i < last; i++) {
        const [x, za, zb] = [pieces[i][1], pieces[i][2], pieces[i + 1][2]];
        const [kind, tone] = this.skinAt(spec, x + (za > zb ? -0.1 : 0.1), y0 + 0.2, raise);
        if (panels || spec.gables || fore) this.skin(kind, x, za, x, zb, y0, y1, rgb(tone, shade(x)));
        else this.side(body, x, za, x, zb, y0, y1, shade(x) < 1 ? (c.map((v) => v * shade(x)) as Rgb) : c);
      }
      for (const piece of pieces) if (inWell(piece)) {
        if (wellLid > y1 - 0.05 || level === 2) {
          face(piece);
          continue;
        }
        // The wall goes on over a lower recess
        const [x0, x1, z] = piece;
        this.paneled(panels, x0, x1, z, y0, Math.max(y0, wellLid), raise, (a, b, p, q) => (foyer === 'brick' ? this.side(this.brick, a, z, b, z, p, q, rgb(brickTone)) : this.side(body, a, z, b, z, p, q, c)));
        const out = overWell((x0 + x1) / 2);
        this.paneled(panels, x0, x1, out, Math.max(y0, wellLid), y1, raise, (a, b, p, q) => this.frontSide(spec, body, a, out, b, out, p, q, raise, c));
        if (out > z + 0.01) this.box(x0, wellLid - 0.02, z, x1, wellLid + 0.1, out + 0.02, trim, 'kt');
      }
      // Of the side toward the rest of the house only what stands in front of it shows
      if (join?.side !== 1) this.side(body, W, pieces[last][2], W, -D, y0, y1, c);
      else if (join.ahead > 0) this.side(body, W, D, W, D - join.ahead, y0, y1, c);
      if (bare && join?.side === 1 && y1 > bare) this.side(body, W, D - Math.max(0, join.ahead), W, -D, Math.max(y0, bare), y1, c);
      this.side(body, W, -D, -W, -D, y0, y1, c);
      if (join?.side !== -1) this.side(body, -W, -D, -W, pieces[0][2], y0, y1, c);
      else if (join.ahead > 0) this.side(body, -W, D - join.ahead, -W, D, y0, y1, c);
      if (bare && join?.side === -1 && y1 > bare) this.side(body, -W, -D, -W, D - Math.max(0, join.ahead), Math.max(y0, bare), y1, c);
    };
    if (uneven?.low) {
      const m = (uneven.top - uneven.edge(uneven.low)) / (uneven.H - uneven.low * uneven.at);
      const lid: Slope = { y: uneven.edge(uneven.low) + m * uneven.H - 0.02, m, down: spec.type === 'side' ? [0, uneven.low] : [uneven.low, 0] };
      this.cutters.push(beneath(lid));
    }
    if (two) {
      walls(raise, split, wall);
      walls(split, eave, upper);
    } else walls(raise, eave, wall);
    // A board where siding ends beside brick or stone
    for (const p of spec.panels ?? []) if (p[2] === 'siding') for (const [i, e] of [p[0], p[1]].entries()) {
      const x = e * W + (i ? -0.05 : 0.05);
      const [y0, y1] = this.reachOf(p, raise);
      const [y, top] = [Math.max(y0, raise), Math.min(y1, eave)];
      if (Math.abs(x) < W - 0.1 && top > y) this.hung('f', x, y, 0.1, top - y, 'solid', trim, 0.025, wallAt(x));
    }

    // White corner boards and downspouts
    for (const s of [-1, 1]) {
      if (join?.side === s || spec.skin === 'stucco') continue;
      const x = s * W;
      const Z = ground1[s < 0 ? 0 : ground1.length - 1][2];
      // The corner over a carport is a post
      const lid = fore && fore.top < eave && Z > D ? fore.top : eave;
      const shelf = lean && (s < 0 ? (lean[1] ?? -1) < -0.98 : (lean[2] ?? 1) > 0.98) && Z < D;
      if (Z > D - 0.5 || shelf) for (const [z, y0, y1] of shelf ? [[Z, raise, split - 0.1], [D, split - 0.1, eave]] : lid < eave ? [[Z, raise, lid], [D, lid, eave]] : [[Z, raise, eave]]) {
        this.box(Math.min(x, x + s * 0.03), y0, z - 0.12, Math.max(x, x + s * 0.03), y1, z + 0.025, trim, 'tbk');
        this.box(x - (s > 0 ? 0.13 : 0), y0, z, x + (s > 0 ? 0 : 0.13), y1, z + 0.028, trim, 'tbklr');
      }
      this.box(Math.min(x, x + s * 0.03), raise, -D - 0.02, Math.max(x, x + s * 0.03), eave, -D + 0.12, trim, 'tbk');
    }

    if (runs && higher > 0.15) for (const [z, e] of [[D, 1], [-D, -1]]) {
      // Between the slope of the house and that of this part, which runs on into it
      const [s, y0, y1] = [join!.side, join!.walls - front - 0.02, eave];
      const [x, far] = [s * W, s * (W + higher / join!.pitch)];
      const [p, q]: V3[] = [[x, y1, z], [far, y1, z]];
      const t = higher / CLAP_TILE;
      this.quad(body, [x, y0, z], ...(s * e > 0 ? [q, p] : [p, q]) as [V3, V3], s * e > 0 ? p : q, [0, 0, s * e > 0 ? t : 0, t, 0, t, 0, t], upper);
    }
    this.cutters = [];
    if (nick) this.cutCorner(nick, W, nick.z, raise, eave, wallFloors, wall, two ? upper : wall, split, body, trim, door, plinth, low);

    // ---- outside stairs from a deck upstairs: planned here, because the rails that they lead through are drawn next
    const flight = spec.upStairs ? ((): Flight | null => {
      const [way, level = 1, at] = spec.upStairs!;
      const s = way === 'left' ? -1 : way === 'right' ? 1 : 0;
      const porch = entry === 'porch' && spec.decks && spec.decks[2] > 0 ? spec.decks : null;
      const floors = porch ? Math.max(1, Math.min(porch[2], wallFloors)) : 0;
      const [px0, px1, back, edge] = porch ? [Math.max(-W, porch[0] * W), Math.min(W, porch[1] * W), inner?.[0] ?? porchWall, inner?.[1] ?? D + depth.porch] : [0, 0, 0, 0];
      const decks = [
        ...balconies.filter((e) => e.out > 0).map(({ x0, x1, floor, out }) => ({ x0, x1, floor, y: raise + floor * FLOOR, back: wallAt((x0 + x1) / 2, floor ? 2 : 1), z: wallAt((x0 + x1) / 2, floor ? 2 : 1) + out })),
        ...(porch && spec.deckOpen && (floors < wallFloors || spec.roofRail) ? [{ x0: px0, x1: px1, floor: floors, y: raise + (floors - 1) * FLOOR + 2.62, back, z: edge }] : []),
        ...(porch && !spec.deckRoom ? Array.from({ length: floors - 1 }, (_, k) => ({ x0: px0, x1: px1, floor: k + 1, y: raise + (k + 1) * FLOOR, back, z: edge })) : []),
        ...(fore && fore.roof === 'flat' && spec.roofRail && !cellar ? [{ x0: fore.x0, x1: fore.x1, floor: spec.fore![4] === 1 ? 1 : wallFloors, y: fore.top + 0.22, back: D, z: fore.z }] : []),
      ].filter((e) => e.floor === level && (at === undefined || (at * W > e.x0 - 0.1 && at * W < e.x1 + 0.1)));
      const deck = decks.sort((a, b) => (s < 0 ? a.x0 - b.x0 : b.x1 - a.x1))[0];
      if (!deck) return null;
      const { y } = deck;
      const wide = Math.min(1.1, s ? 1.1 : deck.x1 - deck.x0 - 0.2);
      const land = s !== 0 && at !== undefined && Math.abs(at * W - (s < 0 ? deck.x0 : deck.x1)) > 0.5;
      const start = land ? Math.max(deck.x0 + wide / 2, Math.min(deck.x1 - wide / 2, at * W)) : 0;
      const z = s && !land ? Math.max(deck.back + 0.04, deck.z - wide) : deck.z;
      const x = land ? start + (s * wide) / 2 : s < 0 ? deck.x0 : s > 0 ? deck.x1 : Math.max(deck.x0 + 0.1, Math.min(deck.x1 - wide - 0.1, (at === undefined ? (deck.x0 + deck.x1) / 2 : at * W) - wide / 2));
      let [foot, n] = [0, 1];
      for (let k = 0; k < 4; k++) {
        n = Math.max(2, Math.round((y - foot) / 0.21));
        foot = Math.min(y - 0.4, s ? this.sodAt(x + s * n * UP_RUN, z + wide / 2) : this.sodAt(x + wide / 2, z + n * UP_RUN));
      }
      const L = n * UP_RUN;
      const clear = (px: number, pz: number): boolean => (Math.abs(px) < W ? site.curb(...world(px, pz)) > 2 : free(px, pz, 0.3));
      if (s ? !clear(x + s * (L + 0.3), z + wide / 2) || !clear(x + s * L * 0.6, z + wide / 2) : !clear(x + wide / 2, z + L + 0.3)) return null;
      const [a, b] = s < 0 ? [x - L, land ? x + wide : x] : s > 0 ? [land ? x - wide : x, x + L] : [x, x + wide];
      /** How high the stairs are over a spot. */
      const over1 = (px: number): number => (s ? y - (Math.max(0, (px - x) * s) / L) * (y - foot) - 0.36 : y - 0.36);
      // Nothing of the house stands in their way, and one can walk through below them where a door is
      const near = (lo: number, hi: number, front1: number): boolean => hi > a + 0.02 && lo < b - 0.02 && front1 > z + 0.02;
      if (s) for (let px = Math.max(-W + 0.1, a + 0.1); px < Math.min(W, b); px += 0.25) if (Math.max(wallAt(px), wallAt(px, 2)) > z + 0.02) return null;
      if ([spec.bay, spec.bay2].some((e) => e && near(e[0] * W - bayHalf(W), e[0] * W + bayHalf(W), D + bayHalf(W) * 0.62))) return null;
      if ((spec.front ?? []).some((row) => row.split(' ').some((t) => t[0] === 'B' && near(Number(t.slice(2)) * W - 1.2, Number(t.slice(2)) * W + 1.2, wallAt(Number(t.slice(2)) * W) + 0.5)))) return null;
      if (porch && deck.y !== raise + (floors - 1) * FLOOR + 2.62 && s && near(px0, px1, edge)) return null;
      const doors = [...(entry === 'none' ? [] : gates.map((g) => [g - 0.6, g + 0.6, raise + 2.1])), ...(spec.lowDoors ?? []).map((e) => [inside(e.at) - 0.6, inside(e.at) + 0.6, 2.1]), ...garages.map((g) => [g * W - gw / 2, g * W + gw / 2, 2.35])];
      if (doors.some(([lo, hi, top1]) => hi > a && lo < b && Math.min(over1(Math.max(a, lo)), over1(Math.min(b, hi))) < top1)) return null;
      return { s, x, z, wide, y, n, rise: (y - foot) / n, foot, land };
    })() : null;
    if (flight) {
      const { s, x, z, wide, y, n, land } = flight;
      this.gate = { at: land ? [x - (s * wide) / 2, y, z] : s ? [x, y, z + wide / 2] : [x + wide / 2, y, z], half: wide / 2 + 0.02 };
      const from1 = land ? x - s * wide : x;
      bays.push(s ? [Math.min(from1, x + s * n * UP_RUN), Math.max(from1, x + s * n * UP_RUN), z + wide] : [x, x + wide, z + n * UP_RUN]);
    }

    // ---- roof
    const rows = spec.front ?? [];
    const over = 0.38;
    // A recess in brick goes on up into the gable over it
    if (spec.type !== 'dutch' && spec.type !== 'mansard' && spec.dormer && spec.dormer !== true && spec.dormer !== 'full') spec = { ...spec, dormer: spec.dormer !== 'none' };
    const under: HouseSpec = spec.gables && foyer === 'brick' ? { ...spec, panels: [...wells.map(([a, b]): Panel => [a / W, b / W, 'brick', brickTone]), ...(spec.panels ?? [])] } : spec;
    const tip = spec.gableColor && (spec.type === 'gable' || spec.type === 'gambrel') ? rgb(spec.gableColor) : null;
    this.fascia = spec.fascia ? rgb(spec.fascia) : null;
    // Over columns along the whole front it is the roof of a house that reaches out as far as they stand
    const ahead1 = { ...f, halfD: D + eaves / 2, cx: f.cx + (f.nx * eaves) / 2, cz: f.cz + (f.nz * eaves) / 2 };
    const [D1, from1] = [ahead1.halfD, eaves / 2];
    if (eaves) this.f = ahead1;
    const top = this.roofOn(under, W, D1, eave, over, tip ? this.wall : body, tip ?? upper, trim, roof, R, raise, (x) => wallAt(x, wallFloors > 1 ? 2 : 1) - from1, join?.side && !(alone && spec.type !== 'flat') ? join : undefined);
    this.f = f;
    if (spec.inset) {
      const [a, b, back] = [Math.max(-1, spec.inset[0]) * W, Math.min(1, spec.inset[1]) * W, D - spec.inset[2]];
      this.panel('solid', [a, eave - 0.02, back], [b, eave - 0.02, back], [b, eave - 0.02, D], [a, eave - 0.02, D], trim.map((v) => v * 0.8) as Rgb);
    }
    if (eaves) this.f = ahead1;
    if (fore) this.foreRoof(spec.foreColor ? { ...spec, gableColor: spec.foreColor } : spec, eaves ? { ...fore, z: fore.z - from1 } : fore, W, D1, eave, spec.foreColor ? rgb(spec.foreColor) : tip ?? rgb(this.skinAt(spec, (fore.x0 + fore.x1) / 2, fore.top - 0.2, raise)[1]), trim, roof, (rows[cellar ? 0 : 1] ?? '').split(' ').some((t) => t && Number(t.slice(2)) * W > fore.x0 && Number(t.slice(2)) * W < fore.x1), raise);
    if (spec.topRoom) this.roomOnTop(spec, W, D, Math.min(spec.topRoom[2], room - 0.3), raise + FLOOR, eave, upper, trim, roof, shut, body);
    for (const row of rowsOf) this.colonnade(row, spec, W, D1, eave, from1, trim, roof);
    this.f = f;
    if (spec.roofStrip) {
      const [a, b, k = 1, out = 0.55, look] = spec.roofStrip;
      const at = ((a + b) / 2) * W;
      this.strip(a < -0.98 && join?.side !== -1 ? -W - 0.2 : a * W, b > 0.98 && join?.side !== 1 ? W + 0.2 : b * W, raise + k * FLOOR + 0.1, k ? Math.max(wallAt(at, 1), wallAt(at, 2)) : wallAt(at), Math.min(out, Math.max(0.3, room - 0.3)), trim, roof, look);
    }
    if (eaves) {
      this.f = ahead1;
      const further = (e: number): number => e + eaves;
      spec = {
        ...spec, sideDormers: Array.isArray(spec.sideDormers) ? spec.sideDormers.map(([side, p, q, ...more]) => [side, further(p), further(q), ...more] as [typeof side, number, number]) : spec.sideDormers,
        skylights: spec.skylights?.map((e) => (typeof e[0] === 'string' ? [e[0], further(e[1]), e[2]!] : e)),
      };
    }
    if (spec.solar && spec.solar !== 'none') {
      const fields = Array.isArray(spec.solar) ? spec.solar : typeof spec.solar === 'string' ? spec.solar.split(' ').map((side): [RoofSide] => [side as RoofSide]) : [undefined];
      for (const field of fields) this.solarOn(spec, W, D1, eave, top, uneven, field);
    }
    if (spec.sideDormers) this.sideDormersOn(spec, W, D1, eave, body, upper, trim, roof, join);
    if (spec.skylights) this.skylightsOn(spec, W, D1, eave);
    this.f = f;

    // ---- side and rear windows
    const sideKinds: Cell[] = ['win', 'winBlind', 'winDark'];
    /** How tall a window can be below a roof edge, or 0 where it would be too low. */
    const fits = (y: number, lid: number): number => (lid - y > 1.499 ? 1.5 : lid - y > 0.95 ? lid - y : 0);
    for (let k = 0; k < wallFloors; k++) {
      const y = raise + k * FLOOR + 0.85;
      const n = Math.max(1, Math.min(4, Math.round((D * 2) / 3.6)));
      for (const s of ['l', 'r'] as const) for (let i = 0; i < n; i++) {
        if (R() < 0.12) continue;
        const [z, kind] = [-D + ((i + 0.5 + (R() - 0.5) * 0.3) * 2 * D) / n, sideKinds[Math.floor(R() * 3)]];
        const h = fits(y, edgeOf(s === 'l' ? -1 : 1) - 0.12);
        if (h && !covered(s, z, y)) this.hung(s, z, y, 0.92, h, kind, trim, 0.04);
      }
      if (!rest) for (const x of W > 3 ? [-W * 0.5, W * 0.5] : [0]) {
        const [kind, h] = [sideKinds[Math.floor(R() * 3)], fits(y, spec.type === 'gable' ? eave - 0.2 + (W - Math.abs(x)) * (spec.pitch ?? 0.72) : spec.type === 'gambrel' ? 99 : (uneven?.edge(-1) ?? eave) - 0.12)];
        if (h) this.hung('k', x, y, 0.92, h, kind, trim, 0.04);
      }
    }
    if (spec.type === 'dutch') for (const s of ['l', 'r'] as const) if (join?.side !== (s === 'l' ? -1 : 1)) for (const z of D > 2.6 ? [-D * 0.32, D * 0.32] : [0]) if (!covered(s, z, eave + 0.7)) this.hung(s, z, eave + 0.7, 0.92, 1.35, sideKinds[z > 0 ? 0 : 1], trim, 0.04);

    // ---- front
    /** Hangs a front door, `tall` with its frame. With two leaves their handles are in the middle. */
    const hang = ({ style = 'storm', color }: FrontDoor, x: number, y: number, z: number, tall = 2.2, around?: Surround): void => {
      const twin = style.startsWith('double');
      if (around) {
        const { sides, over, round, low, grid, own, reach: [a, b] } = around;
        const frame = own ? rgb(color ?? WHITE) : casing;
        ({ tall } = around);
        const top = y + tall + (round ? 0 : over);
        this.hung('f', x + (b - a) / 2, y, a + b, top - y, 'solid', frame, 0.03, z);
        const half = twin ? 0.93 : 0.6;
        for (const [i, s] of [-1, 1].entries()) if (sides[i]) {
          const [p, q] = [x + s * (half - 0.02), x + s * (half - 0.02 + sides[i])];
          this.glass(Math.min(p, q), Math.max(p, q), y + (low ? 0.92 : 0.2), y + tall - 0.12, z + 0.05, grid, frame);
        }
        if (over && round) this.fan(x + (b - a) / 2, y + tall - 0.03, z, (a + b) / 2, over, frame);
        else if (over) this.glass(x - a + 0.1, x + b - 0.1, y + tall - 0.03, top - 0.08, z + 0.05, grid, frame);
      }
      const leaf = (twin ? style.slice(7) || 'half' : style) as DoorStyle;
      const cell: Cell = ({ storm: 'doorStorm', panel: 'doorPanel', oval: 'doorOval', half: 'doorHalf' } as const)[leaf];
      const [paint, h] = [rgb(color ?? WHITE), 2.06 * (tall / 2.2)];
      if (!around) this.hung('f', x, y, twin ? 1.86 : 1.2, tall, 'solid', casing, 0.03, z);
      if (!twin) return this.hung('f', x, y + 0.02, 0.96, h, cell, paint, 0.05, z);
      for (const s of [-1, 1]) {
        const p = (u: number, v: number): V3 => this.on('f', x + s * 0.415, u * 0.405, y + v, 0.05, z);
        this.panel(cell, p(-1, 0.02), p(1, 0.02), p(1, 0.02 + h), p(-1, 0.02 + h), paint, s > 0);
      }
    };
    const twin = door.style?.startsWith('double');
    /** The front door itself, and one on a porch upstairs, which has one leaf. */
    const arched = names(spec.arches, 'door');
    /**
     * The glass around a front door in the wall at depth `z`, as far as there is room for it: up to the next window, door or corner, and up to `lid` where a roof is over it.
     * `span` is where the wall ends that it has to stay in, on level 0 below the living floor.
     */
    const surround = (one: FrontDoor, x: number, y: number, z: number, lid: number, span?: V2, level: 0 | 1 = 1): Surround | undefined => {
      if (!one.pane) return undefined;
      const [glass, ...look] = one.pane.split(' ');
      const [over, sides = ''] = glass.split('/');
      const wide = (e: FrontDoor): number => (e.style?.startsWith('double') ? 0.93 : 0.6);
      const half = wide(one);
      const [from, to] = span ?? (level && entry === 'porch' && spec.decks && !spec.deckIn ? [Math.max(0.17 - W, spec.decks[0] * W), Math.min(W - 0.17, spec.decks[1] * W)] : [0.17 - W, W - 0.17]);
      /** What else is in that wall: its middle and half its width. */
      const others: V2[] = span ? [] : (level ? rows[0] ?? '' : spec.lower ?? '').split(' ').filter((t) => WINDOWS[t[0]] || t[0] === 'B').map((t) => {
        const [w, at] = [WINDOWS[t[0]]?.[1] ?? 2.3, Number(t.slice(2))];
        const shutters = shut && (t[0] === 'B' ? spec.shuttersOn?.includes('bow') : 'bd12a3r'.includes(t[0]) && (!spec.shuttersOn || names(spec.shuttersOn, level - 1, at)));
        return [Math.max(-W + w / 2 + 0.12, Math.min(W - w / 2 - 0.12, at * W)), w / 2 + (shutters ? 0.39 : 0.06)];
      });
      if (!span) {
        for (const e of level ? [spec.door, spec.door2] : spec.lowDoors ?? []) if (e && Math.abs(inside(e.at) - x) > 0.3) others.push([inside(e.at), wide(e)]);
        if (level) for (const bay of [spec.bay, spec.bay2]) if (bay && !bay[2]) others.push([bay[0] * W, bayHalf(W)]);
        if (!level || onGround) for (const at of garages) others.push([at * W, gw / 2 + 0.12]);
      }
      const free = ([-1, 1] as const).map((s) => {
        let room = Math.min(0.45, (s < 0 ? x - from : to - x) - half, ...others.filter(([at]) => (at - x) * s > 0).map(([at, w]) => (at - x) * s - w - half));
        // Up to where the wall steps forward or back
        if (!span) while (room > 0 && Math.abs(wallAt(x + s * (half + room), level) - z) > 0.03) room -= 0.05;
        return !sides.includes(s < 0 ? 'l' : 'r') || room < 0.2 ? 0 : Math.min(0.3, room - 0.07);
      }) as V2;
      // Under a low roof the door gets a little lower to leave room for the light
      const tall = Math.min(2.2, Math.max(1.7, lid - y - 0.12), over ? Math.max(1.95, lid - y - 0.42) : 9);
      const high = !over ? 0 : Math.min(over === 'h' ? 0.52 : 0.38, lid - y - tall - 0.04);
      return { sides: free, over: high > 0.12 ? high : 0, round: over === 'h', tall, low: look.includes('half'), grid: look.includes('grid'), own: look.includes('door'), reach: free.map((e) => half + (e ? e + 0.07 : 0)) as V2 };
    };
    /** Underside of what is over the front door: the roof of a porch on one floor, the floor of one above it, or the edge of the roof. */
    const lidOver = (y: number): number => (entry === 'vestibule' ? raise + 2.33 : foyer ? wellLid : entry === 'porch' && !spec.portico && !(spec.deckIn || (spec.decks && spec.decks[2] < 1)) ? raise + 2.4 : Math.min(eave, y + 2.9)) - 0.03;
    /** Where the wall of the front door ends, if that is not where the front does. */
    const spanOf = (x: number): V2 | undefined => {
      if (entry === 'vestibule') return [x - 0.94, x + 0.94];
      const well = wellAt(x);
      return well && [well[0] + 0.04, well[1] - 0.04];
    };
    /** The glass around the first front door, and what it adds to the width of the landing and of the roof over it. */
    let glazed: Surround | undefined;
    const sideways = (): number => Math.max(0, ...(glazed?.reach ?? []).map((e) => e - (twin ? 0.93 : 0.6)));
    const hangFront = (x: number, y: number, z: number): void => {
      hang(door, x, y, z, 2.2, glazed ??= entry === 'sunporch' || (entry === 'porch' && (spec.deckRoom === 'all' || spec.deckRoom === 'ground')) ? undefined : surround(door, x, y, z, lidOver(y), spanOf(x)));
      // A little way up into the gable where there is one over it
      const lid = eave + ((spec.type === 'gable' && Math.abs(x) < W * 0.7) || (spec.gables ?? []).some((g) => Math.abs(x - g[0] * W) < g[1] * W * 0.6) ? 0.4 : 0);
      const r = Math.min(0.4, (lid - y - 2.4) / 2);
      if (names(spec.arches, 'round') && r > 0.18 && !glazed?.over) this.fan(x, y + 2.34 + r + Math.min(0.3, Math.max(0, lid - y - 2.5 - r * 2) * 0.4), z, r, r, this.frames ?? trim, true);
      if (arched && !glazed?.over) this.fan(x, y + 2.18, z, twin ? 0.93 : 0.6, Math.min(twin ? 0.93 : 0.6, eave - y - 2.3), casing);
    };
    const shade = names(spec.awnings?.[0], 'door') ? spec.awnings! : null;
    const hood = !spec.hood || spec.hood === 'none' ? null : typeof spec.hood === 'string' ? ([spec.hood] as [typeof spec.hood]) : spec.hood;
    const field = rgb(spec.gableColor ?? spec.wall);
    /** An awning over a front door, or over two that share the landing. */
    const shadeDoor = (x: number, y: number, z: number): void => {
      const w = (twin ? 1.1 : 0.78) + shared / 2 + sideways();
      const light = glazed?.over ? glazed.tall + glazed.over - 2.2 : arched ? 0.5 : 0;
      if (shade && spec.roundAwning) this.barrel(shade, x - w, x + w, y + 2.32 + light, z, 1, eave - 0.08);
      else if (shade) this.awning(shade, [x - w, z], [x + w, z], y + 2.5 + light, 0.32, 0.95, 0.2);
      if (hood && entry !== 'sunporch' && entry !== 'vestibule') this.hood(hood, hood[1] ? hood[1] / 2 : w + 0.14, x, y + 2.3 + light * 1.1, z, trim, roof, field, spec.hoodPosts ? { look: spec.hoodPosts, land: entry === 'stoop' ? spec.stepWidth ? spec.stepWidth / 2 : (wantStairs === 'front' ? 0.75 : 0.8) + (twin ? 0.33 : 0) + shared / 2 + sideways() : 0.7, deep: entry === 'stoop' ? depth.stoop : 3 } : undefined);
    };
    const hangDoor = (x: number, y: number, z: number): void => hang(twin ? { ...door, style: (door.style!.slice(7) || 'half') as DoorStyle } : door, x, y, z);
    const hangSecond = (y: number, z: number): void => {
      if (second !== null) hang(spec.door2!, second, y, z, 2.2, spec.deckRoom === 'all' || spec.deckRoom === 'ground' ? undefined : surround(spec.door2!, second, y, z, lidOver(y), spanOf(second)));
    };
    for (const bay of [spec.bay, spec.bay2]) {
      if (!bay) continue;
      const y1 = bay[1] >= wallFloors ? eave - 0.02 : raise + bay[1] * FLOOR + 0.05;
      const bx = Math.max(-W + bayHalf(W) + 0.12, Math.min(W - bayHalf(W) - 0.12, bay[0] * W));
      const under: [number, number] | undefined = spec.type === 'gable' && bay[1] >= wallFloors ? [eave, spec.pitch ?? 0.72] : undefined;
      if (shut && spec.shuttersOn?.split(' ').includes('bays')) for (let k = bay[2] ?? 0; k < Math.min(bay[1], wallFloors); k++) for (const s of [-1, 1]) {
        const x = bx + s * (bayHalf(W) + 0.21);
        if (Math.abs(x) < W - 0.2) this.hung('f', x, raise + k * FLOOR + 0.8, 0.34, 1.5, 'shutter', shut, 0.04, wallAt(x, k ? 2 : 1));
      }
      if (bay[2]) {
        this.tallBay(bx, 0, y1, bay[1], raise, bay === spec.bay2 ? { ...spec, turret: undefined } : spec, wall, trim, roof, !!spec.bayGable && bay === spec.bay, () => {}, under, bay[2], wallAt(bx, 2));
        continue;
      }
      this.tallBay(bx, Math.min(0, low), y1, bay[1], raise, spec, wall, trim, roof, !!spec.bayGable && bay === spec.bay, (x0, z0, x1, z1) => plinth(x0, z0, x1, z1, Math.min(0, low), raise - 0.05), under);
    }

    for (const { s, z, w, shape, from, to } of oriels) {
      // Drawn as if that side were the front
      const own = this.turnTo(s);
      const x = -s * z;
      if (shape === 'box') for (let k = from; k < to; k++) this.boxBay(x, raise + k * FLOOR + 0.75, W, trim);
      else {
        // Its roof stays below the edge of one that slopes down to this side
        const drop = shape === 'turret' || spec.type === 'flat' || spec.type === 'side' || spec.type === 'dutch' ? 0.02 : 0.5;
        const y1 = to >= wallFloors ? edgeOf(s) - drop : raise + to * FLOOR + 0.05;
        this.tallBay(x, Math.min(0, low), y1, to, raise, { ...spec, facing: undefined, turret: shape === 'turret' || undefined }, wall, trim, roof, false, (x0, z0, x1, z1) => plinth(x0, z0, x1, z1, Math.min(0, low), raise - 0.05), undefined, from, W, w);
      }
      this.f = own;
    }

    if (spec.tower) this.towerOn(spec, W, D, room, Math.min(0, low), raise, wall, trim, roof, (x0, z0, x1, z1, a, b) => plinth(x0, z0, x1, z1, a, b));

    const railName = spec.rail ?? 'white';
    const [rail, railCell] = railOf(railName);
    // An iron rail comes with brick steps, any other with wooden ones, unless `steps` says what they are made of
    const [stuff, stuffTone] = (spec.steps ?? (railName === 'iron' ? 'brick' : '')).split(' ');
    const masonry = stuff !== '' && stuff !== 'wood';
    const tone = rgb(stuffTone ?? STEPS[stuff] ?? WHITE);
    const tread = stuff === 'brick' ? rgb('#a19c95') : stuff ? (tone.map((v) => v * (masonry ? 1.18 : 0.85)) as Rgb) : railName === 'red' ? rgb('#8a3a33') : rgb('#8d9196');
    const skirt = stuff ? tone : railName === 'red' || railName === 'brown' ? rail : rgb(WHITE);
    const block: Cell = stuff === 'stone' ? 'block' : stuff === 'concrete' ? 'concrete' : 'brick';
    const flank: Cell = spec.steps && masonry ? block : 'solid';

    /** Whether the porch in front and the one beside the house share a roof. */
    const sameRoof = (): boolean => !!along?.joined && !!spec.decks && !spec.deckGable && along.floors > 0 && along.floors === Math.max(1, Math.min(spec.decks[2], wallFloors)) && spec.decks[2] > 0;

    /** Rails of a ramp, and whether it is there instead of steps. */
    const bars: [Rgb, Cell] = spec.ramp?.[1] ? railOf(spec.ramp[1]) : [rail, railCell];
    const only = spec.ramp?.[2] === 1;

    if (entry === 'ground' && raise > 0.35) entry = 'stoop';
    // Less room for them in front of a part that stands forward
    const taken = fore && !cellar && doorX > fore.x0 && doorX < fore.x1 ? fore.z - D : 0;
    if (entry !== 'none' && entry !== 'ground' && wantStairs === 'front' && depth[entry] + stairRun > room - taken + 0.9) wantStairs = doorX <= 0 ? 'right' : 'left';

    const paint = spec.garageColor ? rgb(spec.garageColor) : trim;
    /** Wide doors show the picture of one twice. */
    const leaves = gw > 3.5 ? [[-gw / 4, gw / 2], [gw / 4, gw / 2]] : [[0, gw]];
    if (sideDoor) {
      const { s, z, w, y, top } = sideDoor;
      const wall: Face = s > 0 ? 'r' : 'l';
      this.hung(wall, z, y, w + 0.24, top - y + 0.12, 'solid', trim, 0.03);
      for (const [u, k] of w > 3.5 ? [[-w / 4, w / 2], [w / 4, w / 2]] : [[0, w]]) this.hung(wall, z + u, y, k, top - y, 'garage', paint, 0.045);
      if ([z, z + 2.5, D].every((e) => free(s * (W + 1.55), e, 1.1))) bays.push(s > 0 ? [W + 0.15, W + 2.95, z - w / 2] : [-W - 2.95, -W - 0.15, z - w / 2]);
    }
    /** Covers the upper corners of a garage door with the wall around it, so that its top is round. */
    const roundTop = (x: number, y: number, z: number): void => {
      if (!spec.garageArch) return;
      const [kind, tone] = (panels ?? []).some((p) => (p[4] ?? 0) < 0 && x > p[0] * W && x < p[1] * W) || onGround ? this.skinAt({ ...spec, panels }, x, onGround ? raise - 0.1 : 0.5, raise) : base === 'wall' ? this.skinAt({ ...spec, panels: undefined }, x, raise + 0.2, raise) : [base as Skin, base === 'brick' ? brickTone : base.startsWith('#') ? base : baseTone ?? '#a9a69f'];
      for (const [u, w] of leaves) this.arch(x + u - w / 2 - 0.12, x + u + w / 2 + 0.12, y + 0.13, z + 0.055, rgb(tone).map((v, i) => Math.min(1, v * (kind === 'brick' ? 0.72 : kind === 'siding' || kind === 'stucco' ? [1.17, 1.1, 0.99][i] : 0.86))) as Rgb);
    };
    // How high each door on the ground is, for the windows it takes the place of
    const doorTops = garages.map((at) => {
      const [x, z] = [at * W, wallAt(at * W, 0)];
      if (!onGround) {
        if (paint !== trim) this.hung('f', x, 0.02, gw + 0.24, Math.min(2.27, raise - 0.02), 'solid', trim, 0.03, z);
        for (const [u, w] of leaves) this.hung('f', x + u, 0.02, w, Math.min(2.15, raise - 0.12), 'garage', paint, 0.04, z);
        roundTop(x, 0.02 + Math.min(2.15, raise - 0.12), z);
        return 0;
      }
      const y = Math.max(low, Math.min(raise, this.yardAt(x, z + 0.3))) + 0.02;
      const h = Math.min(2.15, Math.abs(wallAt(x) - z) > 0.05 && (terrace || wallAt(x) > z) ? raise - y - (terrace ? 0.25 : 0.12) : eave - y - 0.45);
      this.hung('f', x, y, gw + 0.24, h + 0.12, 'solid', trim, 0.03, z);
      for (const [u, w] of leaves) this.hung('f', x + u, y, w, h, 'garage', paint, 0.045, z);
      roundTop(x, y + h, z);
      return y + h;
    });
    if (onGround || join || Array.isArray(spec.garage)) for (const at of garages) bays.push([at * W - gw / 2 - 0.15, at * W + gw / 2 + 0.15, wallAt(at * W, 0)]);
    if (port) {
      this.carport(port, W, D, wallFloors > 1 ? split - 0.1 : eave, raise, trim);
      bays.push([port[0] + 0.1, port[1] - 0.1, port[2]]);
    }
    if (spec.lower && jut) {
      for (const token of spec.lower.split(' ')) {
        const kind = WINDOWS[token[0]];
        const at = Number(token.slice(2)) * W;
        if (!kind || wellAt(at, 0.5) || spec.lowDoors?.some((d) => Math.abs(d.at * W - at) < kind[1] / 2 + 0.65)) continue;
        const w = Math.min(kind[1], W * 0.9);
        const h = Math.min(1.15, raise - 0.85);
        const x = Math.max(-W + w / 2 + 0.2, Math.min(W - w / 2 - 0.2, at));
        this.hung('f', x, raise - 0.3 - h, w, h, kind[0], trim, 0.04, wallAt(x, 0));
        if (shut && spec.shuttersOn && names(spec.shuttersOn.replace(/\ball\b/g, ''), -1, Number(token.slice(2)))) for (const s of [-1, 1]) {
          const u = x + s * (w / 2 + 0.2);
          if (Math.abs(u) < W - 0.15 && !wellAt(u, 0.1)) this.hung('f', u, raise - 0.3 - h, 0.34, h, 'shutter', shut, 0.04, wallAt(u, 0));
        }
        if (names(spec.awnings?.[0], -1, Number(token.slice(2)))) this.awning(spec.awnings!, [x - w / 2 - 0.12, wallAt(x, 0)], [x + w / 2 + 0.12, wallAt(x, 0)], raise - 0.14, 0.5, 0.6);
      }
    } else if (spec.garage === undefined && raise > 1.5 && base !== 'posts' && !join && !parts && !spec.lowDoors && spec.cellar === undefined && !(spec.deckIn && isOpen(spec.deckBase))) this.hung('f', -Math.sign(doorX || 1) * W * 0.4, raise - 1.05, 1.0, 0.72, 'winSmall', trim, 0.04);

    for (const token of spec.cellar?.split(' ') ?? []) {
      const kind = WINDOWS[token[0]];
      if (!kind) continue;
      const w = Math.min(kind[1], W * 0.9);
      const x = Math.max(-W + w / 2 + 0.15, Math.min(W - w / 2 - 0.15, Number(token.slice(2)) * W));
      const z = wallAt(x, 0);
      // As high as there is room between the ground and the living floor
      const h = Math.min(token[0] === 's' ? 0.45 : 0.65, raise - 0.14 - Math.max(0, this.yardAt(x, z + 0.2)) - 0.08);
      if (h > 0.18) this.hung('f', x, raise - 0.14 - h, w, h, kind[0], trim, 0.04, z);
    }

    for (const { one, x, y, z, tall } of lows) {
      const lid = tall ? 99 : raise;
      hang(one, x, y, z, Math.max(1.7, Math.min(2.2, lid - y - 0.12)), surround(one, x, y, z, Math.min(lid, eave), undefined, tall ? 1 : 0));
      if (names(spec.awnings?.[0], 'low') && spec.roundAwning) this.barrel(spec.awnings!, x - 0.78, x + 0.78, Math.min(lid - 0.3, y + 2.3), z, 0.95);
      else if (names(spec.awnings?.[0], 'low')) this.awning(spec.awnings!, [x - 0.78, z], [x + 0.78, z], Math.min(lid - 0.02, y + 2.45), 0.32, 0.95, 0.2);
      if (hood && entry === 'none') this.hood(hood, hood[1] ? hood[1] / 2 : one.style?.startsWith('double') ? 1.24 : 0.92, x, Math.min(lid - 0.02, y + 2.26), z, trim, roof, field, spec.hoodPosts ? { look: spec.hoodPosts, land: 0.3, deep: 3 } : undefined);
      walks.push([x, z, true]);
    }

    /** The wall that the front door is in. */
    const F = foyer ? D0 : wallAt(doorX);
    let openZ = D;
    /** Where the walk to the street begins, and how far the steps reach to one side of that. */
    let [walkX, aside] = [gates[0], 0];
    /** How far a second flight of steps reaches to the other side, where there is one and room for it. */
    let mirror = 0;
    const twice = (foot: number, z: number): boolean => !!spec.stairs?.endsWith('both') && (Math.abs(foot) < W ? site.curb(...world(foot, z)) > 2 : free(foot, z, 0.3));
    if (entry === 'sunporch' || entry === 'vestibule') {
      const full = entry === 'sunporch';
      const half = full ? Math.min(W - 0.05, Math.max(1.7, W * 0.82)) : 1.08;
      const px = full ? Math.sign(doorX || 1) * (W - half) : Math.max(-W + half, Math.min(W - half, doorX));
      const z = F + depth[entry];
      const h = full ? 2.45 : 2.35;
      const [x0, x1] = [px - half, px + half];
      const foot = Math.min(0, low);
      const c = base === 'wall' || full ? wall : rgb('#a9a69f');
      if (spec.foreBase) for (const e of [[x0, z, x1, z], [x1, z, x1, F], [x0, F, x0, z]]) plinth(e[0], e[1], e[2], e[3], foot, raise, spec.foreBase);
      else if (base === 'wall' || spec.skin === 'brick') {
        this.side(body, x0, z, x1, z, foot, raise, c);
        this.side(body, x1, z, x1, F, foot, raise, c);
        this.side(body, x0, F, x0, z, foot, raise, c);
      } else for (const [ax, az, bx, bz] of [[x0, z, x1, z], [x1, z, x1, F], [x0, F, x0, z]]) this.panel('concrete', [ax, foot, az], [bx, foot, bz], [bx, raise, bz], [ax, raise, az], rgb('#a9a69f'));
      this.side(body, x0, z, x1, z, raise, raise + h, wall);
      this.side(body, x1, z, x1, F, raise, raise + h, wall);
      this.side(body, x0, F, x0, z, raise, raise + h, wall);
      const y = raise + h;
      if (full) {
        this.plane([x0 - 0.2, y, z + 0.25], [x1 + 0.2, y, z + 0.25], [x1 + 0.2, y + 0.5, F], [x0 - 0.2, y + 0.5, F], porchRoof, trim);
        const dx = Math.sign(doorX || 1) * (half - 0.75) + px;
        hangFront(dx, raise, z);
        shadeDoor(dx, raise, z);
        if (second !== null) hang(spec.door2!, Math.max(x0 + 0.7, Math.min(x1 - 0.7, second)), raise, z);
        const free = 2 * half - 1.5;
        const n = Math.max(1, Math.round(free / 1.05));
        for (let i = 0; i < n; i++) {
          const wx = doorX >= 0 ? x0 + ((i + 0.5) * free) / n : x1 - ((i + 0.5) * free) / n;
          this.hung('f', wx, raise + 0.8, Math.min(0.98, free / n - 0.06), 1.4, i % 2 ? 'winBlind' : 'win', trim, 0.05, z);
        }
        openZ = z;
      } else {
        this.slice(body, z, half, y, 0, y + half * 0.5, wall, false, px);
        this.plane([x0 - 0.22, y - 0.1, F], [x0 - 0.22, y - 0.1, z + 0.22], [px, y + half * 0.52, z + 0.22], [px, y + half * 0.52, F], porchRoof, trim, 0.13);
        this.plane([x1 + 0.22, y - 0.1, z + 0.22], [x1 + 0.22, y - 0.1, F], [px, y + half * 0.52, F], [px, y + half * 0.52, z + 0.22], porchRoof, trim, 0.13);
        hangFront(px, raise, z);
        shadeDoor(px, raise - 0.05, z);
        openZ = z;
      }
      const sx = full ? Math.sign(doorX || 1) * (half - 0.75) + px : px;
      if (raise > 0.25) {
        const land = wantStairs === 'front' ? 0.35 : 1.1;
        this.box(sx - 0.7, foot, z, sx + 0.7, raise, z + land, tread, 'kb', masonry ? block : 'solid');
        if (wantStairs === 'front') this.steps(sx, z + land, raise, spec.stepWidth ?? 1.4, 'front', tread, rail, railCell, skirt, false, flank);
        else {
          this.steps(sx + (wantStairs === 'right' ? 0.7 : -0.7), z, raise, 1.1, wantStairs, tread, rail, railCell, skirt, !masonry, flank);
          this.railing([sx - 0.7, raise, z + land], [sx + 0.7, raise, z + land], rail, railCell);
        }
        openZ = z + land + (wantStairs === 'front' ? stairRun : 0);
      }
    } else if (entry === 'porch' && spec.decks) {
      const [wall, edge] = inner ?? [lean ? wallAt(((spec.decks[0] + spec.decks[1]) / 2) * W) : porchWall, D + depth.porch];
      /** Depth of the wall that a door on it is in. */
      const doorAt = (x: number): number => (step > 0.05 ? Math.max(wall, D + aheadAt(x)) : wall);
      // Under a dutch roof the slope is steep at its edge, so porch roofs go on into it
      this.tuck = spec.type === 'dutch' ? 0.25 : 0;
      const ends = [Math.max(-W, spec.decks[0] * W), Math.min(W, spec.decks[1] * W)];
      let end = spec.stairs === 'end left' ? -1 : spec.stairs === 'end right' || spec.stairs === 'end both' ? 1 : 0;
      const down = spec.stepsAt === undefined ? gates : [inside(spec.stepsAt)];
      // Beside the porch, or in front of it from a landing of their own
      const ahead = end && spec.stepsAt !== undefined && edge + 1.4 < D + room;
      const from = ahead ? down[0] + end * 0.6 : ends[end < 0 ? 0 : 1];
      const [foot, footZ] = [from + end * (stairRun + 0.3), edge + (ahead ? 0.6 : -0.6)];
      // Straight down in front instead where something stands in their way
      if (end && !(Math.abs(foot) < W ? site.curb(...world(foot, footZ)) > 2 : free(foot, footZ, 0.3))) end = 0;
      /** Where a second flight begins at the left, and whether it is there. */
      const from2 = ahead ? down[0] - 0.6 : ends[0];
      const pair = end > 0 && twice(from2 - stairRun - 0.3, footZ);
      const wide = spec.stepWidth ?? 1.45 + shared;
      walkX = down[0];
      // A ramp leaves at the end of the porch if the front goes on beside it, else from a landing in front of it
      const gaps = down.map((x): V2 => [x, end ? 0.55 : wide / 2 + 0.055]);
      let [slide, gate]: [V2 | null, number | null] = [null, null];
      if (spec.ramp && spec.ramp[0] !== 'front' && !end) {
        const s = spec.ramp[0] === 'left' ? -1 : 1;
        const tip = ends[s < 0 ? 0 : 1];
        const atEnd = (): V2 | null => this.rampDown(tip, edge - 1.2, raise, s, free, ...bars, tread, skirt, masonry);
        const inFront = (): V2 | null => {
          const g = Math.max(ends[0] + 0.6, Math.min(ends[1] - 0.6, only ? down[0] : down[0] + s * (wide / 2 + 0.75)));
          const foot = this.rampDown(g + s * 0.6, edge + 0.01, raise, s, free, ...bars, tread, skirt, masonry);
          if (foot) gate = g;
          return foot;
        };
        const beside = W - s * tip > 1.5;
        slide = beside ? atEnd() : inFront();
        if (slide) this.rampEnd = beside ? s : 0;
        else {
          slide = beside ? inFront() : atEnd();
          if (slide && !beside) this.rampEnd = s;
        }
        if (slide && only) gaps.length = 0;
        if (gate !== null) gaps.push([gate, 0.55]);
      }
      /** The end that the steps, or a ramp in their place, leave the porch at. */
      const exit = ahead ? 0 : end || (slide && only ? this.rampEnd : 0);
      if (pair && !ahead) this.rampEnd = -1;
      if (along?.joined) this.turn = { s: along.s, roof: sameRoof() ? [along.s * (W + along.out + 0.25), along.s * W] : null, front: true };
      const z = this.porches(spec, W, wall, edge - wall, raise, eave, wallFloors, gaps.sort((a, b) => a[0] - b[0]), exit, trim, porchRoof, rail, railCell, tread, hangDoor);
      [this.rampEnd, this.tuck, this.turn] = [0, 0, null];
      if (gate !== null) {
        this.box(gate - 0.6, masonry ? Math.min(0, low) : raise - 0.18, z, gate + 0.6, raise, z + 1.21, tread, 'kb', masonry ? block : 'solid');
        this.railing([gate - 0.6, raise, z + 1.16], [gate + 0.6, raise, z + 1.16], ...bars);
        if (only) this.railing([gate + (spec.ramp![0] === 'left' ? 0.6 : -0.6), raise, z], [gate + (spec.ramp![0] === 'left' ? 0.6 : -0.6), raise, z + 1.16], ...bars, 0.92, false);
      }
      const room0 = spec.deckRoom === 'all' || spec.deckRoom === 'ground';
      if (room0 && exit) {
        // The door of a closed porch is where the steps end, in its side
        const from = ends[exit < 0 ? 0 : 1];
        for (const [w, h, out, c, color] of [[0.56, 2.16, 0.03, 'solid', trim], [0.46, 2.06, 0.05, 'doorHalf', rgb(door.color ?? WHITE)]] as const) {
          const p = (u: number, v: number): V3 => [from + exit * out, raise + v, z - 0.62 - exit * u];
          this.panel(c, p(-w, 0), p(w, 0), p(w, h), p(-w, h), color);
        }
      } else if (aisle?.at === undefined) hangFront(doorX, raise, room0 ? z : doorAt(doorX));
      hangSecond(raise, spec.deckRoom === 'all' || spec.deckRoom === 'ground' ? z : doorAt(second ?? 0));
      if (spec.decks[2] < 1) shadeDoor(gates[0], raise, doorAt(gates[0]));
      openZ = z + stairRun;
      if (end) {
        if (ahead) {
          const [x0, x1, out] = [down[0] - 0.6, down[0] + 0.6, z + 1.15];
          const far = end < 0 ? x1 : x0;
          this.box(x0, masonry ? Math.min(0, low) : raise - 0.16, z, x1, raise, out, tread, 'kb', masonry ? block : 'solid');
          if (!masonry) for (const [a, b, c, d] of [[x0, out, x1, out], [far, z, far, out]]) this.mesh(spec.deckBase, [a, 0, b], [c, 0, d], [c, raise - 0.16, d], [a, raise - 0.16, b], skirt);
          this.railing([x0, raise, out - 0.05], [x1, raise, out - 0.05], rail, railCell);
          if (!pair) this.railing([far, raise, z], [far, raise, out - 0.05], rail, railCell, 0.92, false);
        }
        if (pair) {
          this.steps(from2, ahead ? z + 0.03 : z - 1.17, raise, 1.1, 'left', tread, rail, railCell, skirt, !masonry, flank, true);
          // The walk leads to the one at the right, and nothing grows where this one is
          mirror = from2 - stairRun - 0.3 - foot;
        }
        this.steps(from, ahead ? z + 0.03 : z - 1.17, raise, 1.1, end < 0 ? 'left' : 'right', tread, rail, railCell, skirt, !masonry, flank, true);
        [walkX, aside, openZ, wantStairs] = [foot, -end * (stairRun + 0.3), footZ, 'front'];
      } else if (spec.ramp?.[0] === 'front') openZ = this.rampAhead(down[0], z, raise, wide, D + room - z - 0.2, ...bars, tread, masonry ? tone : skirt);
      else if (!slide || !only) for (const x of down) this.steps(x, z, raise, wide, 'front', tread, rail, railCell, skirt, false, flank);
      if (slide && only) [walkX, openZ] = slide;
      else if (slide) walks.push(slide);
    } else if (entry === 'porch' && spec.portico) {
      const z = D + depth.porch;
      this.columns(spec, spec.portico, W, D, z, Math.min(0, low), raise, spec.portico[2] < wallFloors ? raise + spec.portico[2] * FLOOR - 0.1 : eave, eave, trim, porchRoof);
      hangFront(doorX, raise, D);
      hangSecond(raise, D);
      for (const x of gates) this.steps(x, z, raise, spec.stepWidth ?? 2.2 + shared, 'front', tread, rail, railCell, skirt, false, flank);
      openZ = z + stairRun;
    } else if (entry === 'porch') {
      const z = D + depth.porch;
      this.box(-W, raise - 0.18, D, W, raise, z, tread, 'k');
      const under = raise - 0.18;
      if (under > 0.25) {
        const n = Math.max(2, Math.round((W * 2) / 1.6));
        for (let i = 0; i < n; i++) this.mesh(spec.deckBase, [-W + (i * 2 * W) / n, 0, z - 0.03], [-W + ((i + 1) * 2 * W) / n, 0, z - 0.03], [-W + ((i + 1) * 2 * W) / n, under, z - 0.03], [-W + (i * 2 * W) / n, under, z - 0.03], trim);
        for (const [x, a, c] of [[-W, D, z], [W, z, D]] as const) this.mesh(spec.deckBase, [x, 0, a], [x, 0, c], [x, under, c], [x, under, a], trim);
      }
      const y = raise + 2.35;
      const posts = W > 4 ? 5 : 4;
      for (let i = 0; i < posts; i++) {
        const x = -W + 0.12 + (i * (2 * W - 0.24)) / (posts - 1);
        this.box(x - 0.08, raise, z - 0.2, x + 0.08, y, z - 0.04, trim, 'tb');
      }
      this.box(-W, y - 0.02, z - 0.22, W, y + 0.2, z - 0.02, trim, 'tk');
      this.plane([-W - 0.25, y + 0.2, z + 0.25], [W + 0.25, y + 0.2, z + 0.25], [W + 0.25, y + 0.75, D], [-W - 0.25, y + 0.75, D], porchRoof, trim);
      hangFront(doorX, raise, D);
      hangSecond(raise, D);
      const gap = 0.75 + shared / 2;
      let from = -W + 0.1;
      for (const x of [...gates].sort((a, b) => a - b)) {
        this.railing([from, raise, z - 0.12], [x - gap, raise, z - 0.12], rail, railCell, 0.85, false);
        from = x + gap;
      }
      this.railing([from, raise, z - 0.12], [W - 0.1, raise, z - 0.12], rail, railCell, 0.85, false);
      this.railing([-W + 0.1, raise, D], [-W + 0.1, raise, z - 0.12], rail, railCell, 0.85, false);
      this.railing([W - 0.1, raise, D], [W - 0.1, raise, z - 0.12], rail, railCell, 0.85, false);
      for (const x of gates) this.steps(x, z, raise, 1.45 + shared, 'front', tread, rail, railCell, skirt, false, flank);
      openZ = z + stairRun;
    } else if (entry === 'stoop') {
      hangFront(doorX, sill, foyer ? F - nook : F);
      hangSecond(sill, foyer ? F - nook : shared ? F : wallAt(second ?? 0));
      if (foyer && !door.pane) {
        // Narrow panes beside the door and a light over it, in the frame of the door
        const own = this.frames;
        if (casing === trim) this.frames = null;
        const [pane, beside] = (spec.foyerPane ?? 's/lr').split('/');
        if (!twin && !shared) for (const x of gates) for (const e of [-1, 1]) if (beside === undefined || beside.includes(e < 0 ? 'l' : 'r')) this.hung('f', x + e * 0.76, sill + 0.5, 0.26, 1.5, 'winDark', trim, 0.04, F - nook);
        if (spec.foyerPane && pane !== 's' && WINDOWS[pane]) {
          const h = Math.min(WINDOWS[pane][2], wellLid - sill - 2.75);
          if (h > 0.3) for (const x of gates) this.paneAt(pane, x, sill + 2.5 + Math.min(0.25, (wellLid - sill - 2.75 - h) / 2), F - nook, h, trim);
        } else if (pane && !arched && !names(spec.arches, 'round') && (wellLid === wellTop || wellLid > sill + 3.2)) for (const x of gates) this.hung('f', x, sill + 2.5, 1.05, Math.max(0.4, Math.min(0.85, wellTop - sill - 2.8)), 'winSmall', trim, 0.04, F - nook);
        this.frames = own;
      }
      const land = depth.stoop;
      // No rails where it is only a step
      const rail1 = foyer && spec.foyerSill !== undefined && sill < 0.45 ? NO_RAIL : rail;
      const lw = spec.stepWidth ? spec.stepWidth / 2 : (wantStairs === 'front' ? 0.75 : 0.8) + (twin ? 0.33 : 0) + shared / 2 + sideways();
      for (const [i, x] of gates.entries()) {
        const f0 = i && !foyer ? wallAt(x) : F;
        const z = f0 + land;
        shadeDoor(x, sill, foyer ? f0 - nook : f0);
        if (masonry) this.box(x - lw, Math.min(0, low), f0 - nook, x + lw, sill, z, tone, 'kbt', block);
        else if (sill > 0.7) {
          this.mesh(spec.deckBase, [x - lw, 0, z], [x + lw, 0, z], [x + lw, sill - 0.12, z], [x - lw, sill - 0.12, z], skirt);
          this.mesh(spec.deckBase, [x + lw, 0, z], [x + lw, 0, f0], [x + lw, sill - 0.12, f0], [x + lw, sill - 0.12, z], skirt);
          this.mesh(spec.deckBase, [x - lw, 0, f0], [x - lw, 0, z], [x - lw, sill - 0.12, z], [x - lw, sill - 0.12, f0], skirt);
        }
        this.box(x - lw, sill - 0.14, f0 - nook, x + lw, sill, z, tread, 'k');
        const s = spec.ramp?.[0] === 'left' ? -1 : 1;
        const slide = spec.ramp && spec.ramp[0] !== 'front' && !i ? this.rampDown(x + s * lw, f0 + 0.02, sill, s, free, ...bars, tread, skirt, masonry) : null;
        if (slide) {
          if (only) {
            this.railing([x - lw, sill, z], [x + lw, sill, z], ...bars);
            this.railing([x - s * lw, sill, f0 + 0.05], [x - s * lw, sill, z], ...bars, 0.92, false);
            [walkX, openZ, wantStairs] = [...slide, 'front'];
          } else {
            this.railing([x - s * lw, sill, f0 + 0.05], [x - s * lw, sill, z], rail1, railCell, 0.92, false);
            this.steps(x, z, sill, lw * 2, 'front', tread, rail1, railCell, skirt, false, flank);
            [openZ, wantStairs] = [z + stairRun, 'front'];
            walks.push(slide);
          }
        } else if (spec.ramp?.[0] === 'front') {
          openZ = this.rampAhead(x, z, sill, spec.stepWidth ?? Math.max(1.3, lw * 2), room - land - 0.2, ...bars, tread, masonry ? tone : skirt);
          wantStairs = 'front';
        } else if (wantStairs === 'front') {
          this.railing([x - lw, sill, f0 + 0.05], [x - lw, sill, z], rail1, railCell, 0.92, false);
          this.railing([x + lw, sill, z], [x + lw, sill, f0 + 0.05], rail1, railCell, 0.92, false);
          this.steps(x, z, sill, lw * 2, 'front', tread, rail1, railCell, skirt, false, flank);
          openZ = z + stairRun;
        } else {
          // Two doors apart have one flight each, away from the other
          const s = gates.length > 1 && spec.stairs === 'both' ? (x < gates[1 - i] ? -1 : 1) : wantStairs === 'right' ? 1 : -1;
          if (!i) wantStairs = s > 0 ? 'right' : 'left';
          this.railing([x - lw, sill, z], [x + lw, sill, z], rail1, railCell);
          if (gates.length < 2 && twice(x - s * (lw + stairRun + 0.3), f0 + land / 2)) {
            this.steps(x - s * lw, f0, sill, land, s > 0 ? 'left' : 'right', tread, rail1, railCell, skirt, !masonry, flank);
            mirror = -s * (0.8 + stairRun);
          } else this.railing([x - s * lw, sill, f0 + 0.05], [x - s * lw, sill, z], rail1, railCell, 0.92, false);
          this.steps(x + s * lw, f0, sill, land, s > 0 ? 'right' : 'left', tread, rail1, railCell, skirt, !masonry, flank);
          openZ = z;
        }
      }
      // A small hood keeps the rain off the step on about half of them
      if (R() < 0.45 && !spec.hood && !foyer && !shade && !spec.roofStrip && !spec.columns && !arched && !glazed?.over && !(spec.gables ?? []).some((g) => Math.abs(g[0] - door.at) < g[1])) {
        const w = 0.85 + sideways();
        this.plane([doorX - w, sill + 2.28, F + 0.95], [doorX + w, sill + 2.28, F + 0.95], [doorX + w, sill + 2.6, F], [doorX - w, sill + 2.6, F], roof, trim, 0.09);
      }
    } else if (entry === 'ground') {
      hangFront(doorX, Math.max(0.05, raise), F);
      shadeDoor(gates[0], Math.max(0.05, raise), F);
      hangSecond(Math.max(0.05, raise), wallAt(second ?? 0));
    }
    if (along) {
      const { s, near, far, out, floors, y, joined, steps: way, foot } = along;
      // Drawn like a porch in front of a house that looks to that side: `u` counts from left to right as seen from there, which is toward the back at the
      // right side of the house, and toward the street at its left
      const face: Frame = { cx: f.cx, cz: f.cz, nx: f.rx * s, nz: f.rz * s, rx: -f.nx * s, rz: -f.nz * s, halfW: 100, halfD: W };
      const u = (z: number): number => -s * z;
      const [a, b] = [Math.min(u(near), u(far)), Math.max(u(near), u(far))];
      this.f = face;
      this.soil = Math.min(0, ...[a, b].flatMap((x) => [W + 0.1, W + out].map((z) => this.yardAt(x, z)))) - 0.05;
      const [deckBase, roofs] = [spec.deckBase ?? (y > 2.3 ? 'posts' : undefined), joined && sameRoof()];
      const look: HouseSpec = {
        ...spec, decks: [a / 100, b / 100, floors], deckBase, deckIn: undefined, deckGable: undefined, gables: undefined, deckOpen: roofs ? spec.deckOpen : undefined, deckRoom: undefined,
      };
      if (onWall(look)) for (const [x0, z0, x1, z1] of [[a, W + out, b, W + out], [b, W + out, b, W], [a, W, a, W + out]]) plinth(x0, z0, x1, z1, Math.min(low, this.soil), y - 0.2, deckBase === 'base' ? undefined : deckBase);
      const mid = (a + b) / 2;
      const [end, wide] = [way === 'front' ? -s : way === 'back' ? s : 0, Math.min(spec.stepWidth ?? 1.3, b - a - 0.4)];
      this.turn = roofs ? { s: s > 0 ? -1 : 1, roof: [u(near) - s * 0.25, u(D)], front: false } : null;
      const z = this.porches(look, 100, W, out, y, eave, roofs ? wallFloors : 99, way === 'out' ? [[mid, wide / 2 + 0.055]] : [], end, trim, porchRoof, rail, railCell, tread, hangDoor);
      // Its roof is closed at the ends, where it does not go on around the corner
      if (floors && !roofs) for (const [x, e] of [[a, -1], [b, 1]]) {
        const top = y + (floors - 1) * FLOOR + 2.42;
        const [p, q]: V3[] = [[x, top - 0.02, W], [x, top - 0.02, z - 0.02]];
        this.panel('solid', e > 0 ? q : p, e > 0 ? p : q, [x, top + 0.38, W], [x, top + 0.38, W], trim);
      }
      if (way === 'out') this.steps(mid, z, y, wide, 'front', tread, rail, railCell, skirt, false, flank);
      else if (end) this.steps(end < 0 ? a : b, z - 1.17, y, 1.1, end < 0 ? 'left' : 'right', tread, rail, railCell, skirt, !masonry, flank, true);
      [this.turn, this.soil, this.f] = [null, 0, f];
      if (way === 'front' && foot) walks.push(foot);
    }
    if (entry !== 'none' && !aside) for (const x of gates.slice(1)) walks.push([x, openZ]);
    for (const e of all1) if (e.floor === 'attic') this.loft(spec, e, W, wallAt((e.x0 + e.x1) / 2, wallFloors > 1 ? 2 : 1), eave, trim, rail, railCell);
    for (const { x0, x1, floor, out, up } of balconies) {
      const wood = spec.deckColor ? rgb(spec.deckColor) : trim;
      const [back, front, mid] = [out < 0 ? D + out : wallAt((x0 + x1) / 2, floor ? 2 : 1), out < 0 ? D : wallAt((x0 + x1) / 2, floor ? 2 : 1) + out, (x0 + x1) / 2];
      for (let k = floor; k < (out < 0 ? wallFloors : floor + 1); k++) {
        const y = raise + k * FLOOR + (out < 0 && k ? 0.1 : 0);
        this.box(x0, y - 0.18, back, x1, y, front, wood, 'k');
        const [a, b, z] = [x0 + 0.06, x1 - 0.06, front - 0.06];
        this.railing([a, y, z], [b, y, z], spec.deckColor ? wood : rail, railCell, 0.95);
        // One inside the front has walls beside it, unless it is at a corner, where a post holds the roof
        for (const [x, end] of [[a, x0 < 0.1 - W], [b, x1 > W - 0.1]] as const) {
          if (out > 0 || end) this.railing([x, y, back], [x, y, z], spec.deckColor ? wood : rail, railCell, 0.95, false);
          if (out < 0 && end) this.box(x - 0.08, y, z - 0.08, x + 0.08, k === wallFloors - 1 ? eave : y + FLOOR, z + 0.05, trim, 'tb');
        }
        if (!(rows[k] ?? '').split(' ').some((t) => t && Number(t.slice(2)) * W > x0 && Number(t.slice(2)) * W < x1)) this.hung('f', mid, y + 0.02, Math.min(1.7, x1 - x0 - 0.3), 2.05, 'slider', trim, 0.05, back);
      }
      if (out < 0 && up !== 'gable') this.panel('solid', [x0, eave - 0.02, back], [x1, eave - 0.02, back], [x1, eave - 0.02, D], [x0, eave - 0.02, D], trim.map((v) => v * 0.8) as Rgb);
      // Not where a porch, a door, a garage or another balcony is below it
      if (spec.balconyPosts && out > 0.5) for (const x of x1 - x0 > 4.5 ? [x0 + 0.1, mid, x1 - 0.1] : [x0 + 0.1, x1 - 0.1]) {
        const taken1 = (entry === 'porch' && x > (spec.decks?.[0] ?? -1) * W - 0.1 && x < (spec.decks?.[1] ?? 1) * W + 0.1) || garages.some((g) => Math.abs(g * W - x) < gw / 2 + 0.05) || (entry !== 'none' && gates.some((g) => Math.abs(g - x) < 0.6));
        const at = front - 0.12;
        const below = balconies.some((e) => e.out > 0 && e.floor < floor && x > e.x0 - 0.1 && x < e.x1 + 0.1);
        if (!taken1 && !below && wallAt(x, 0) < at - 0.1) this.stand4(spec.balconyPosts, x, this.yardAt(x, at) - 0.1, at, raise + floor * FLOOR - 0.18);
      }
    }
    if (flight) {
      this.gate = null;
      const wood = spec.deckColor ? rgb(spec.deckColor) : trim;
      this.flight(flight, tread, stuff === 'wood' ? skirt : wood, ...(spec.upRail ? railOf(spec.upRail) : spec.deckColor ? [wood, 'balusters'] as [Rgb, Cell] : [rail, railCell] as [Rgb, Cell]));
    }
    if (aisle) {
      const { s, y, z, end, open, at, out: away } = aisle;
      const wall: Face = s > 0 ? 'r' : 'l';
      const face = at ?? s * W;
      if (at !== undefined) {
        // The front door, drawn as if that side of the part in front were the front
        const own = this.turnTo(s);
        hang(all.door ?? door, -s * (z - 0.6), y, s * face);
        if (arched) this.fan(-s * (z - 0.6), y + 2.18, s * face, 0.6, 0.6, trim);
        if (hood) this.hood(hood, hood[1] ? hood[1] / 2 : 0.92, -s * (z - 0.6), y + 2.3, s * face, trim, roof, field);
        this.f = own;
      } else {
        this.hung(wall, z - 0.6, y, 1.12, 2.16, 'solid', trim, 0.03);
        this.hung(wall, z - 0.6, y + 0.02, 0.92, 2.04, 'doorStorm', rgb(WHITE), 0.05);
      }
      if (names(spec.awnings?.[0], 'side') || (at !== undefined && shade)) this.awning(spec.awnings!, [face, z - 0.6 + s * 0.75], [face, z - 0.6 - s * 0.75], y + 2.5, 0.32, 0.95, 0.2);
      const [x0, x1] = s > 0 ? [face, face + 1.15] : [face - 1.15, face];
      const yard = this.yardAt(face + s * 0.6, z - 0.6);
      if (at === undefined && (spec.sideDoor?.[2] ?? 0) < 0 && free(s * (W + 0.8), z, 0.4)) walks.push([s * (W + 0.8), z - 0.6]);
      if (open && away) {
        // Down to that side
        const own = this.turnTo(s);
        const [u, v] = [-s * (z - 0.6), s * face + 1.15];
        this.box(u - 0.6, masonry ? Math.min(yard - 0.2, y - 0.2) : y - 0.16, v - 1.15, u + 0.6, y, v, tread, 'kb', masonry ? block : 'solid');
        if (y - yard > 0.2) {
          for (const e of [-0.6, 0.6]) {
            const [p, q]: V3[] = e < 0 ? [[u + e, 0, v - 1.15], [u + e, 0, v]] : [[u + e, 0, v], [u + e, 0, v - 1.15]];
            if (!masonry) this.panel('lattice', [p[0], yard - 0.1, p[2]], [q[0], yard - 0.1, q[2]], [q[0], y - 0.16, q[2]], [p[0], y - 0.16, p[2]], skirt);
            this.railing([p[0], y, p[2]], [q[0], y, q[2]], rail, railCell, 0.92, false);
          }
          this.steps(u, v, y, spec.stepWidth ?? 1.2, 'front', tread, rail, railCell, skirt, false, flank);
        }
        this.f = own;
        walks.push([face + s * (1.5 + stairRun), z - 0.6]);
      } else if (at !== undefined && open && y - yard <= 0.2) walks.push([face + s * 0.6, z - 0.6]);
      else if (open && y - yard > 0.2) {
        const out = face + s * 1.1;
        this.box(x0, masonry ? Math.min(yard - 0.2, y - 0.2) : y - 0.16, z - 1.2, x1, y, z, tread, 'b', masonry ? block : 'solid');
        if (!masonry) for (const [a, b, c, d] of [[out, z, out, z - 1.2], [out, z - 1.2, face, z - 1.2]]) this.panel('lattice', [a, yard - 0.1, b], [c, yard - 0.1, d], [c, y - 0.16, d], [a, y - 0.16, b], skirt);
        this.railing([out, y, z], [out, y, z - 1.15], rail, railCell);
        this.railing([out, y, z - 1.15], [face + s * 0.05, y, z - 1.15], rail, railCell, 0.92, false);
        this.steps(face + s * 0.6, z, y, 1.05, 'front', tread, rail, railCell, skirt, false, masonry ? flank : 'lattice');
        walks.push([face + s * 0.6, end]);
      }
    }
    for (const { s, za, zb, out, y, lid, way, panes, stand, run, more } of annexes) {
      const [far, side, mid] = [s * (W + out), (s > 0 ? 'r' : 'l') as Face, (za + zb) / 2];
      const [x0, x1] = [Math.min(s * W, far), Math.max(s * W, far)];
      const [paint, buf] = spec.roomColor ? [rgb(spec.roomColor), this.wall] : [wall, body];
      /** Its walls, from left to right as seen from outside: the one toward the street first, then the outer one. */
      const around: [number, number, number, number][] = s > 0 ? [[W, za, far, za], [far, za, far, zb], [far, zb, W, zb]] : [[far, za, -W, za], [far, zb, far, za], [-W, zb, far, zb]];
      const soil = Math.min(this.yardAt(far, za), this.yardAt(far, zb), this.yardAt(s * W, za)) - 0.15;
      if (stand === 'posts' || (base === 'posts' && !stand)) {
        this.box(x0, y - 0.2, zb, x1, y, za, trim, 't');
        for (const z of [za - 0.12, zb + 0.12]) this.box(far - s * 0.12 - 0.09, soil, z - 0.09, far - s * 0.12 + 0.09, y - 0.2, z + 0.09, trim, 'tb');
      } else if (y - soil > 0.2) for (const e of around) plinth(...e, Math.min(low, soil), y, stand === 'base' ? undefined : stand ?? undefined);
      const top = y + 2.32 + more * FLOOR;
      // How high its roof may go under the edge of the one above
      const over = spec.type === 'side' || spec.type === 'dutch' || spec.type === 'flat' ? Math.max(0.3, eave - top) : Math.max(0.25, edgeOf(s) - top - 0.25);
      const rise = lid === 'lean' ? Math.min(out * 0.45, over) : lid === 'gable' ? Math.min((za - zb) * 0.3, 1.2, over + 0.4) : lid === 'front' ? Math.min(out * 0.32, 1.1, over + 0.2) : 0.05;
      for (const [ax, az, bx, bz] of around) this.side(buf, ax, az, bx, bz, y, top, paint);
      const cap = (p: V3, q: V3, r0: V3): void => {
        const L = Math.hypot(q[0] - p[0], q[2] - p[2]) / CLAP_TILE;
        const u = (Math.hypot(r0[0] - p[0], r0[2] - p[2]) / CLAP_TILE);
        this.quad(buf, p, q, r0, r0, [0, 0, L, 0, u, rise / CLAP_TILE, u, rise / CLAP_TILE], paint);
      };
      const [o, xm, peak] = [0.16, (x0 + x1) / 2, top + rise];
      /** Ends of a slope that runs along the side wall, from left to right as seen from outside. */
      const [p, q] = s > 0 ? [za + o, zb - o] : [zb - o, za + o];
      if (lid === 'gable') {
        const m = rise / ((za - zb) / 2);
        const [l, e] = [s > 0 ? [W, far + o] : [far - o, -W], top - o * m];
        cap([far, top, s > 0 ? za : zb], [far, top, s > 0 ? zb : za], [far, peak, mid]);
        this.plane([l[0], e, za + o], [l[1], e, za + o], [l[1], peak + 0.05, mid], [l[0], peak + 0.05, mid], roof, trim, 0.12);
        this.plane([l[1], e, zb - o], [l[0], e, zb - o], [l[0], peak + 0.05, mid], [l[1], peak + 0.05, mid], roof, trim, 0.12);
      } else if (lid === 'front') {
        const m = rise / (out / 2);
        for (const [z, a, b] of [[za, x0, x1], [zb, x1, x0]]) cap([a, top, z], [b, top, z], [xm, peak, z]);
        this.plane([far + s * o, top - o * m, p], [far + s * o, top - o * m, q], [xm, peak + 0.05, q], [xm, peak + 0.05, p], roof, trim, 0.12);
        this.plane([s * W, top, q], [s * W, top, p], [xm, peak + 0.05, p], [xm, peak + 0.05, q], roof, trim, 0.12);
      } else {
        if (rise > 0.1) for (const [z, a, b] of [[za, x0, x1], [zb, x1, x0]]) cap([a, top, z], [b, top, z], [s * W, peak, z]);
        const drop = lid === 'lean' ? (o * rise) / out : 0;
        this.plane([far + s * o, top + 0.1 - drop, p], [far + s * o, top + 0.1 - drop, q], [s * W, peak + 0.1, q], [s * W, peak + 0.1, p], roof, trim, 0.14);
      }
      if (spec.roomColor || (spec.skin !== 'brick' && spec.skin !== 'stucco')) {
        this.hung('f', far - s * 0.05, y, 0.1, top - y, 'solid', trim, 0.025, za);
        this.hung(side, za - 0.05, y, 0.1, top - y, 'solid', trim, out + 0.025);
      }
      // Door and windows. One toward the street beside the door needs a wide room
      const [outer, street = ''] = panes === 'glass' ? ['', ''] : panes.split('/');
      const roomy = way === 'front' && out > 2.3;
      const doorAt = roomy && street ? far - s * 0.8 : xm;
      const leaf: FrontDoor = { at: 0, style: 'half' };
      const row = (letters: string, a: number, b: number, hangIt: (u: number, w: number, h: number, c: Cell) => void): void => {
        [...letters].forEach((c, i) => {
          const kind = WINDOWS[c];
          if (kind) hangIt(a + ((b - a) * (i + 0.5)) / letters.length, Math.min(kind[1], Math.abs(b - a) / letters.length - 0.12), Math.min(kind[2], 1.38), kind[0]);
        });
      };
      for (let k = 0; k <= more; k++) row(outer, zb + 0.1, za - 0.1, (u, w, h, c) => this.hung(side, u, y + k * FLOOR + (h < 1 ? 1.2 : 0.82), w, h, c, trim, out + 0.05));
      for (let k = 1; k <= more; k++) row(street || '1', x0 + 0.1, x1 - 0.1, (u, w, h, c) => this.hung('f', u, y + k * FLOOR + (h < 1 ? 1.2 : 0.82), w, h, c, trim, 0.05, za));
      if (way !== 'front' || roomy) row(street, way === 'front' ? s * (W + 0.05) : x0 + 0.1, way === 'front' ? far - s * 1.4 : x1 - 0.1, (u, w, h, c) => this.hung('f', u, y + (h < 1 ? 1.2 : 0.82), w, h, c, trim, 0.05, za));
      if (panes === 'glass') {
        const [n, m] = [Math.max(1, Math.round((za - zb - 0.2) / 0.95)), Math.max(1, Math.round((out - 0.2) / 0.95))];
        for (let i = 0; i < n; i++) if (way !== 'side' || Math.abs(zb + 0.1 + ((i + 0.5) * (za - zb - 0.2)) / n - mid) > 1) this.hung(side, zb + 0.1 + ((i + 0.5) * (za - zb - 0.2)) / n, y + 0.72, (za - zb - 0.2) / n - 0.08, 1.45, i % 2 ? 'winBlind' : 'win', trim, out + 0.05);
        if (way !== 'front') for (let i = 0; i < m; i++) this.hung('f', x0 + 0.1 + ((i + 0.5) * (out - 0.2)) / m, y + 0.72, (out - 0.2) / m - 0.08, 1.45, i % 2 ? 'winBlind' : 'win', trim, 0.05, za);
      }
      if (way === 'none') continue;
      const own = way === 'side' ? this.turnTo(s) : null;
      const { lawn: sod0 } = this;
      if (own) this.lawn = null;
      const [u, z] = own ? [-s * mid, W + out] : [doorAt, za];
      hang(leaf, u, y, z);
      const w = Math.min(1.2, own ? za - zb : out);
      if (run) {
        this.box(u - w / 2, masonry ? Math.min(soil, low) : y - 0.16, z, u + w / 2, y, z + 0.35, tread, 'kb', masonry ? block : 'solid');
        this.steps(u, z + 0.35, y, w, 'front', tread, rail, railCell, skirt, false, flank);
      }
      [this.f, this.lawn] = [f, sod0];
      if (!own) walks.push([doorAt, za + run]);
    }
    if (spec.shop) {
      this.groundShop(spec.shop, W, D, low, raise, doorX);
      hangDoor(doorX, raise, D + 0.07);
    }

    for (let k = 0; k < spec.floors; k++) {
      if (k === 0 && entry === 'sunporch') continue;
      if (spec.type === 'mansard' && (spec.dormers || spec.roofDormers || spec.dormer === 'none') && k === spec.floors - 1) continue;
      let row = rows[k];
      if (spec.type === 'dutch' && k === Math.ceil(spec.floors) - 1) {
        // In the long dormer. None of them may reach past its ends
        const span = dormerSpan(spec, W);
        if (!span) continue;
        const { wall, sill, lid } = dutchRoof(spec.pitch, D, eave);
        row = (row ?? (span[1] - span[0] > 5 ? '2@-.45 2@.45' : '1@-.45 1@.45')).split(' ').filter((t) => WINDOWS[t[0]]).map((t) => {
          const half = Math.min(WINDOWS[t[0]][1] / 2 + 0.12, (span[1] - span[0]) / 2);
          return `${t[0]}@${(Math.max(span[0] + half, Math.min(span[1] - half, Number(t.slice(2)) * W)) / W).toFixed(3)}`;
        }).join(' ');
        this.windowsOn(row, sill + 0.14 - 0.85, () => wall, trim, shut, W, spec, k, lid - 0.12);
        continue;
      }
      // None where the front is open or a garage door is as high as they are
      const clear = (x: number): boolean => k > 0 || !((port && x > port[0] && x < port[1]) || garages.some((at, i) => Math.abs(at * W - x) < gw / 2 + 0.3 && doorTops[i] > raise + 0.8) || lows.some((e) => e.tall && Math.abs(e.x - x) < 1 && e.y + 2.2 > raise + 0.8));
      const shown = port || onGround || lows.some((e) => e.tall) ? row?.split(' ').filter((t) => clear(Number(t.slice(2)) * W)).join(' ') : row;
      /** Depth of the wall that a window is in: over a recess that of the wall going on there, and over the roof of a part standing forward that of the house. */
      const depthAt = (x: number): number => (overRoof(x) ? D : wellAt(x) ? (k ? wallAt(x, 2) : wellLid < wellTop - 0.05 ? overWell(x) : D) : wallAt(x, k ? 2 : 1));
      const overRoof = (x: number): boolean => {
        if (!fore || cellar || fore.top < eave || x < fore.x0 || x > fore.x1 || raise + k * FLOOR + 1 < fore.top) return false;
        const [mid, half] = [(fore.x0 + fore.x1) / 2, (fore.x1 - fore.x0) / 2];
        // Unless it is in the gable of that part
        return !(typeof fore.roof === 'number' && spec.fore![4] === undefined && fore.top + this.foreRise(spec, fore, W, D, eave) * (1 - (Math.abs(x - mid) + 0.3) / half) > raise + k * FLOOR + 1.9);
      };
      const wide = W * (gambrel && k === spec.floors - 1 ? 0.74 : 1);
      const over = shown?.split(' ').filter((t) => overRoof(Number(t.slice(2)) * wide)) ?? [];
      if (over.length) {
        // A little higher where that roof slopes up to them
        const lift = fore!.roof === 'lean' ? Math.max(0, Math.min(0.45, fore!.top + 0.44 + (fore!.z - D) * 0.25 - raise - k * FLOOR - 0.76)) : 0;
        this.windowsOn(over.join(' '), raise + k * FLOOR + lift, depthAt, trim, shut, wide, spec, k);
        row = shown!.split(' ').filter((t) => !over.includes(t)).join(' ');
      } else row = shown;
      if (row) this.windowsOn(row, raise + k * FLOOR, depthAt, trim, shut, wide, spec, k);
    }

    // ---- chimney, bins, yard
    if (spec.timber) this.timbers(spec, W, D, raise, eave, wallFloors, (x, level) => wallAt(x, level), doorX, fore);
    if (spec.shrubs) {
      const front = (a: number, b: number, z: number): void => void edges.push([Math.max(-W - 0.3, a), Math.min(W + 0.3, b), z]);
      for (const [a, b, z] of [...foot, ...ground1]) front(a, b, z);
      for (const { x0, x1, z, full } of rowsOf) if (full) front(x0, x1, z);
      if (inner) front(spec.decks![0] * W, spec.decks![1] * W, inner[1]);
      else if (entry === 'porch' && spec.decks) front(spec.decks[0] * W, spec.decks[1] * W, D + depth.porch);
      else if (entry === 'porch' || entry === 'sunporch') front(-W, W, D + depth[entry]);
      else if (entry === 'vestibule') front(doorX - 1.1, doorX + 1.1, D + depth[entry]);
      for (const bay of [spec.bay, spec.bay2]) if (bay && !bay[2]) front(bay[0] * W - bayHalf(W), bay[0] * W + bayHalf(W), D + bayHalf(W) * 0.62);
      if (spec.tower && !spec.tower[4]) front(spec.tower[0] * W - spec.tower[2] / 2, spec.tower[0] * W + spec.tower[2] / 2, D + spec.tower[2] / 2);
      for (const e of (rows[0] ?? '').split(' ')) if (e[0] === 'B' && raise < 1.6) front(Number(e.slice(2)) * W - 1.1, Number(e.slice(2)) * W + 1.1, wallAt(Number(e.slice(2)) * W) + 0.42);
    }
    const built: Built = { top: front + Math.max(top, crown), openZ: entry === 'none' ? null : openZ, doorX: walkX, bays, walks, edges };
    this.fascia = null;
    [this.frames, this.framesOn] = [null, null];
    this.lawn = null;
    // A lower part has only those that a photo shows in it
    if (!join || join.side) for (const [at, back, color, wide] of stacks) {
      const top0 = rear && (spec.above || (back > front0 && at > rear.span[0] - 0.01 && at < rear.span[1] + 0.01)) ? Math.max(top, crown) : top;
      const beside = Math.abs(at) > 0.98;
      const [x, z] = [beside ? Math.sign(at) * (W + 0.28) : at * W, back > 0 ? D - back : D + 0.28];
      // One against a wall is wider up to the roof
      const wall = beside || back <= 0;
      const half = wide ? wide / (wall ? 3 : 2) : 0.45;
      const [w, d, brick] = [beside ? 0.32 : half, beside ? half : back > 0 ? 0.45 : 0.32, rgb(color ?? '#93513f')];
      if (wall) this.box(x - w * (beside ? 1 : 1.5), Math.min(0, this.yardAt(x, z)) - 0.2, z - d * (beside ? 1.5 : 1), x + w * (beside ? 1 : 1.5), eave - 0.6, z + d * (beside ? 1.5 : 1), brick, 'b', 'brick');
      this.box(x - w, wall ? eave - 0.6 : eave - 0.2, z - d, x + w, top0 + 0.75, z + d, brick, 'b', 'brick');
      this.box(x - w - 0.05, top0 + 0.75, z - d - 0.05, x + w + 0.05, top0 + 0.86, z + d + 0.05, rgb('#8a857d'), 'b');
    }
    if (join) return built;
    if (!stacks.length && !rear && R() < 0.38 && top > 0) {
      const [x, z] = [W * (0.2 + R() * 0.3) * (R() < 0.5 ? -1 : 1), -D * (0.1 + R() * 0.5)];
      if (!all.chimney) {
        this.box(x - 0.3, eave - 0.2, z - 0.3, x + 0.3, top + 0.75, z + 0.3, rgb('#93513f'), 'b', 'brick');
        this.box(x - 0.34, top + 0.75, z - 0.34, x + 0.34, top + 0.86, z + 0.34, rgb('#8a857d'), 'b');
      }
    }
    // As far as a porch reaches along the front, and where the steps and landing are
    const lip = entry === 'porch' || entry === 'sunporch' ? D + depth[entry] : D;
    if (wantStairs !== 'front') aside = (wantStairs === 'right' ? 1 : -1) * (0.8 + stairRun);
    // The yard lies in front of all parts of the house, and its walk leads to the part with the front door
    const low1 = entry === 'none' && !steps ? walks.shift() : undefined;
    const [stepX, stepZ] = steps && entry === 'none' ? [steps.doorX + middle, steps.openZ!] : low1 ? [low1[0] + middle, low1[1]] : [walkX + middle, openZ];
    const wide = parts ? Math.min(room, reach(-middle)) : room;
    this.f = parts ? { ...f, halfW: whole, cx: f.cx - f.rx * middle, cz: f.cz - f.rz * middle } : f;
    // As deep as the whole house, where a part of it stands behind the front
    const more = rest / 2;
    if (rest) this.f = { ...this.f, halfD: D + more, cx: this.f.cx - f.nx * more, cz: this.f.cz - f.nz * more };
    if (all.frontGarage) {
      const [at, doors = 1] = all.frontGarage;
      const [x, half] = [at * whole, doors * 1.38 + 0.32];
      const out = D + more + Math.min(...[-half, 0, half].map((e) => reach(x + e - middle))) - 0.1;
      const way = this.bankGarage(all.frontGarage, x, half, out, Math.min(5.6, out - D - more - 0.9), trim);
      if (way) bays.push([way[0] - middle, way[1] - middle, way[2] - more]);
    }
    /** The same for the whole house: a part that stands back leaves the yard to go on as far as its own front. */
    const bank: Bank | null = brow && {
      brow: brow.map(([x, z]): V2 => [x + middle, z + more]), fill, sod: (x, z) => sod(x - middle, z - more),
      back: (x) => D + more - Math.max(0, parts?.find((p) => x > p.span[0] * whole && x < p.span[1] * whole)?.back ?? 0),
    };
    const { drive, back: end, paved } = this.yard(all, this.f, site, wide, stepZ + more, stepX, R, (x, z) => ground(x - middle, z - more), lip + more, [Math.min(stepX - 1.1, stepX + aside, stepX + mirror), Math.max(stepX + 1.1, stepX + aside, stepX + mirror)], bays.map(([a, b, z]) => [a + middle, b + middle, z + more]), walks.map(([x, z, low]) => [x + middle, z + more, low || sunken || undefined]), bank, sunken || !!low1?.[2], edges.map(([a, b, z]) => [a + middle, b + middle, z + more]));
    const back = end - more;
    this.f = f;
    // No meters or downspouts on a side where another part stands or the corner is open
    const gone = [beside.l || ground1[0][2] < D - 0.5 || aisle?.s === -1 || along?.s === -1 || nick?.s === -1 || edgeOf(-1) < eave || oriels.some((e) => e.s < 0) || annexes.some((e) => e.s < 0), beside.r || ground1[ground1.length - 1][2] < D - 0.5 || aisle?.s === 1 || along?.s === 1 || nick?.s === 1 || edgeOf(1) < eave || oriels.some((e) => e.s > 0) || annexes.some((e) => e.s > 0)];
    homeThings(this, {
      at: [f.cx, f.cz], W, D, raise, eave, drive, back, paved, room, doorX,
      homes: spec.decks ? wallFloors : wallFloors > 1 && W > 3.6 ? 2 : 1,
      porch: entry === 'porch' && !spec.deckRoom && !spec.deckIn ? lip : null,
      yard: (x, z) => lawn?.(x, z) ?? ground(x, z) - this.y0,
      street: (x, z) => site.street(...world(x, z)),
      blocked: (x, z, radius) => !!gone[x > 0 ? 1 : 0] || site.blocked(...world(x, z), radius),
    });
    this.clean = false;
    return built;
  }

  /** The wall across a corner that is cut off, with a window on each floor or a door. */
  private cutCorner({ s, c, what }: { s: number; c: number; what: string }, W: number, Z: number, raise: number, eave: number, floors: number, wall: Rgb, upper: Rgb, split: number, body: Buf, trim: Rgb, door: FrontDoor, plinth: (x0: number, z0: number, x1: number, z1: number, low: number, raise: number) => void, low: number): void {
    const [ax, az, bx, bz] = s > 0 ? [W - c, Z, W, Z - c] : [-W, Z - c, c - W, Z];
    plinth(ax, az, bx, bz, low, raise);
    this.side(body, ax, az, bx, bz, raise, Math.min(split, eave), wall);
    if (eave > split) this.side(body, ax, az, bx, bz, split, eave, upper);
    this.panel('solid', [s * (W - c), eave - 0.02, Z], [s * W, eave - 0.02, Z - c], [s * W, eave - 0.02, Z], [s * W, eave - 0.02, Z], trim.map((v) => v * 0.8) as Rgb);
    const L = c * Math.SQRT2;
    const hang = (y: number, w: number, h: number, cell: Cell, color: Rgb, out: number): void => {
      const p = (u: number, v: number): V3 => [(ax + bx) / 2 + ((bx - ax) * u) / L + s * out * 0.71, v, (az + bz) / 2 + ((bz - az) * u) / L + out * 0.71];
      this.panel(cell, p(-w / 2, y), p(w / 2, y), p(w / 2, y + h), p(-w / 2, y + h), color);
    };
    for (let k = 0; k < floors; k++) {
      const y = raise + k * FLOOR;
      if (what === 'door' && !k) {
        const w = Math.min(1.12, L - 0.1);
        hang(y, w, 2.2, 'solid', trim, 0.03);
        hang(y + 0.02, w - 0.2, 2.06, 'doorHalf', rgb(door.color ?? WHITE), 0.05);
        continue;
      }
      const pane = WINDOWS[what === 'door' ? '1' : what[Math.min(k, what.length - 1)] ?? ''];
      if (pane && eave - y > 1.7) hang(y + 0.85, Math.min(pane[1], L - 0.24), Math.min(pane[2], eave - y - 1), pane[0], trim, 0.045);
    }
  }

  /** A garage at the sidewalk whose roof is about as high as the yard behind it. Returns where its driveway begins, or nothing where there is no room for it. */
  private bankGarage([, doors = 1, stuff, rail]: NonNullable<HouseSpec['frontGarage']>, x: number, half: number, out: number, deep: number, trim: Rgb): Bay | null {
    if (deep < 1.4) return null;
    const [x0, x1, back] = [x - half, x + half, out - deep];
    const y0 = Math.min(this.yardAt(x0, out), this.yardAt(x1, out));
    const top = y0 + 2.5;
    const [kind, tone] = (stuff ?? 'concrete').split(' ');
    for (const [a, b, c, d] of [[x0, out, x1, out], [x1, out, x1, back], [x1, back, x0, back], [x0, back, x0, out]]) {
      if (kind === 'brick' || kind === 'stone') this.skin(kind, a, b, c, d, y0 - 0.6, top, rgb(tone ?? STEPS[kind]));
      else this.side(this.plaster, a, b, c, d, y0 - 0.6, top, rgb(kind.startsWith('#') ? kind : tone ?? STEPS.concrete));
    }
    this.box(x0 - 0.06, top, back, x1 + 0.06, top + 0.14, out + 0.06, rgb('#c9c5bb'), 'b', 'concrete');
    for (let i = 0; i < doors; i++) {
      const at = x + (i - (doors - 1) / 2) * 2.76;
      this.hung('f', at, y0, 2.5, 2.18, 'solid', trim, 0.03, out);
      this.hung('f', at, y0 + 0.02, 2.3, 2.06, 'garage', rgb(WHITE), 0.045, out);
    }
    if (rail) {
      const [bars, cell] = railOf(rail);
      const y = top + 0.14;
      this.railing([x0, y, out - 0.03], [x1, y, out - 0.03], bars, cell, 0.95);
      for (const e of [x0, x1]) this.railing([e, y, back], [e, y, out - 0.03], bars, cell, 0.95, false);
    }
    return [x0, x1, out];
  }

  /** A balcony in the gable: in front of a glass door, or with less than 0 the floor and rail of one cut into it. */
  private loft(spec: HouseSpec, { x0, x1, out, up }: { x0: number; x1: number; out: number; up?: number | 'gable' }, W: number, z: number, eave: number, trim: Rgb, rail: Rgb, railCell: Cell): void {
    const y = eave + (typeof up === 'number' ? up : 0.12);
    const [mid, back, front] = [(x0 + x1) / 2, out < 0 ? z + out : z, out < 0 ? z : z + out];
    const wood = spec.deckColor ? rgb(spec.deckColor) : trim;
    const [bars, cell]: [Rgb, Cell] = spec.upRail ? railOf(spec.upRail) : [spec.deckColor ? wood : rail, railCell];
    if (out > 0.3 || out < 0) this.box(x0, y - 0.16, back, x1, y, front, wood, 'k');
    // One inside ends at the slope of the roof
    const over = spec.type === 'gable' ? (x: number): number => eave + (W - Math.abs(x)) * (spec.pitch ?? 0.72) : spec.type === 'gambrel' ? (x: number): number => (Math.abs(x) > W * 0.74 ? eave + ((W - Math.abs(x)) / (W * 0.26)) * 2.35 : eave + 2.35 + (W * 0.74 - Math.abs(x)) * 0.52) : (x: number): number => {
      const g = spec.gables?.find((e) => Math.abs(mid - e[0] * W) < e[1] * W);
      return eave + (g ? (g[1] * W - Math.abs(x - g[0] * W)) * (typeof g[3] === 'number' ? g[3] : 0.55) : 2.4);
    };
    const [a, b] = [x0, x1].map((x) => (out < 0 && over(x) < y + 0.9 ? Math.sign(x) * Math.max(0.6, W - (y + 0.9 - eave) / (spec.type === 'gambrel' ? 9 : spec.pitch ?? 0.72)) : x));
    this.railing([a + 0.05, y, front - 0.05], [b - 0.05, y, front - 0.05], bars, cell, 0.92);
    if (out > 0.12) for (const x of [x0 + 0.05, x1 - 0.05]) this.railing([x, y, back], [x, y, front - 0.05], bars, cell, 0.92, false);
    const h = Math.min(2.05, over(mid) - y - 0.3);
    if (h > 0.9) this.hung('f', mid, y + 0.02, Math.min(1.7, x1 - x0 - 0.2), h, 'slider', trim, 0.05, back);
  }

  /** What is cut out of the gable for balconies: from where to where, from which height on, and how deep. */
  private holesIn({ balconies }: HouseSpec, W: number, eave: number): { x0: number; x1: number; y: number; out: number }[] {
    return (balconies ?? []).flatMap(([a, b, floor, out = 0.9, up]) => (out < 0 && (floor === 'attic' || up === 'gable') ? [{ x0: Math.max(-W, a * W), x1: Math.min(W, b * W), y: floor === 'attic' ? eave + (typeof up === 'number' ? up : 0.12) : eave, out }] : []));
  }

  /** A gable toward the street with balconies cut into it. */
  private openGable(spec: HouseSpec, body: Buf, D: number, outline: V2[], holes: ReturnType<HouseBuilder['holesIn']>, raise: number, wall: Rgb, trim: Rgb, wallAt: (x: number) => number): void {
    const solid = (p: V2[]): boolean => p.length > 2 && Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) > 0.02;
    let left = [outline];
    for (const { x0, x1, y, out } of holes) {
      left = left.flatMap((p) => [clip(p, (x) => x0 - x), clip(p, (x) => x - x1), clip(clip(clip(p, (x) => x - x0), (x) => x1 - x), (_, v) => y - v)]).filter(solid);
      const inner = clip(clip(clip(outline, (x) => x - x0), (x) => x1 - x), (_, v) => v - y);
      if (solid(inner)) this.sheet(body === this.brick ? 'brick' : body === this.plaster ? 'stucco' : 'siding', inner, D + out, wall);
      const lid = (x: number): number => Math.max(...inner.filter((p) => Math.abs(p[0] - x) < 0.01).map((p) => p[1]), y);
      this.side(body, x0, D, x0, D + out, y, lid(x0), wall);
      this.side(body, x1, D + out, x1, D, y, lid(x1), wall);
    }
    for (const p of left) this.gableOn(spec, body, D, p, raise, wall, trim, wallAt);
  }

  /** What holds up the roof over a carport, its ceiling, and the door behind it. */
  private carport([x0, x1, back]: Bay, W: number, D: number, lid: number, raise: number, trim: Rgb): void {
    const dark = trim.map((v) => v * 0.55) as Rgb;
    this.panel('solid', [x0, lid - 0.02, back], [x1, lid - 0.02, back], [x1, lid - 0.02, D], [x0, lid - 0.02, D], dark);
    this.box(x0, lid - 0.28, D - 0.14, x1, lid, D, trim, 'tk');
    const post = (x: number, z: number): void => this.box(x - 0.06, this.yardAt(x, z) - 0.1, z - 0.06, x + 0.06, lid - 0.2, z + 0.06, trim, 'tb');
    for (const [s, open] of [[-1, x0 < -W + 0.05], [1, x1 > W - 0.05]] as const) {
      if (!open) continue;
      this.box(Math.min(s * W, s * (W - 0.14)), lid - 0.28, back, Math.max(s * W, s * (W - 0.14)), lid, D - 0.14, trim, 'tfk');
      for (const z of [D - 0.08, (D + back) / 2]) post(s * (W - 0.08), z);
    }
    if (x1 - x0 > 6) post((x0 + x1) / 2, D - 0.08);
    const x = (x0 + x1) / 2 + (x1 > W - 0.05 ? -0.12 : 0.12) * (x1 - x0);
    const floor = this.yardAt(x, back + 0.4);
    const step = rgb('#8f8c85');
    if (raise - floor > 0.3) for (const [z, y] of [[0.85, raise - 0.02], [1.2, (raise + floor) / 2]]) this.box(x - 0.6, floor - 0.1, back, x + 0.6, y, back + z, step, 'kb');
    this.hung('f', x, raise, 1.08, 2.14, 'solid', trim, 0.03, back);
    this.hung('f', x, raise + 0.02, 0.9, 2.02, 'doorHalf', dark, 0.05, back);
  }

  /** Four columns on a terrace, and the roof that comes out over them from the slope behind. */
  private columns({ type, pitch }: HouseSpec, [from, to]: [number, number, number], W: number, D: number, z: number, low: number, raise: number, lid: number, eave: number, trim: Rgb, roof: Rgb): void {
    const [x0, x1] = [Math.max(-W, from * W), Math.min(W, to * W)];
    this.box(x0, low, D, x1, raise, z, rgb('#a9a69f'), 'kb', 'concrete');
    for (let i = 0; i < 4; i++) {
      const x = x0 + 0.25 + ((x1 - x0 - 0.5) * i) / 3;
      const at = (k: number, y: number): V3 => [x + 0.15 * Math.sin((k * Math.PI) / 3), y, z - 0.24 + 0.15 * Math.cos((k * Math.PI) / 3)];
      for (let k = 0; k < 6; k++) this.panel('solid', at(k, raise), at(k + 1, raise), at(k + 1, lid - 0.3), at(k, lid - 0.3), trim);
      for (const y of [raise, lid - 0.44]) this.box(x - 0.2, y, z - 0.44, x + 0.2, y + 0.14, z - 0.04, trim, y > raise ? 't' : 'b');
    }
    this.box(x0, lid - 0.3, z - 0.4, x1, lid, z - 0.08, trim, 't');
    for (const x of [x0, x1 - 0.32]) this.box(x, lid - 0.3, D, x + 0.32, lid, z - 0.4, trim, 'tfk');
    this.panel('solid', [x0, lid - 0.02, D], [x1, lid - 0.02, D], [x1, lid - 0.02, z], [x0, lid - 0.02, z], trim.map((v) => v * 0.85) as Rgb);
    this.apron({ type, pitch }, x0, x1, lid + 0.02, z + 0.28, D, lid === eave ? eave : null, trim, roof);
  }

  /** A roof over what stands in front of the house, its edge at y and `out`: half as steep as that of the house, until it meets that one, whose edge is at `eave`. */
  private apron({ type, pitch }: Pick<HouseSpec, 'type' | 'pitch'>, x0: number, x1: number, y: number, out: number, D: number, eave: number | null, trim: Rgb, roof: Rgb): void {
    let [back, rise] = [D, 0.45];
    if (eave !== null && (type === 'side' || type === 'hip')) {
      const m = pitch ?? (type === 'hip' ? 0.52 : 0.6);
      const over = type === 'hip' ? eave - 0.06 + m * (D + 0.5) : eave + m * D;
      back = Math.max(0, (over - y - (m / 2) * out) / (m / 2));
      rise = (m / 2) * (out - back);
    }
    this.plane([x0 - 0.28, y, out], [x1 + 0.28, y, out], [x1 + 0.28, y + rise, back], [x0 - 0.28, y + rise, back], roof, trim, 0.18);
  }

  /**
   * A column from the ground up to y1, its middle at x and z: 'square' or 'round', or of masonry, with a color and its width behind that, on a foot that is written the same way
   * with its height.
   */
  private pillar(x: number, z: number, y1: number, look: string, foot?: string | null): void {
    if (this.detail.off && this.brick.off) return;
    const read = (text: string): [string, Rgb, number] => {
      const words = text.split(' ');
      const kind = words.find((w) => /^[a-z]/.test(w)) ?? 'square';
      return [kind, rgb(words.find((w) => w[0] === '#') ?? STEPS[kind] ?? WHITE), Number(words.find((w) => Number(w) > 0) ?? 0)];
    };
    const ground = this.yardAt(x, z) - 0.12;
    const post = (kind: string, tone: Rgb, half: number, y0: number, y1: number, top: boolean): void => {
      const around: [number, number][] = kind === 'round'
        ? Array.from({ length: 9 }, (_, i) => [x + half * Math.sin(((i - 0.5) * Math.PI) / 4), z + half * Math.cos(((i - 0.5) * Math.PI) / 4)])
        : [[x - half, z + half], [x + half, z + half], [x + half, z - half], [x - half, z - half], [x - half, z + half]];
      for (let i = 1; i < around.length; i++) {
        const [[xa, za], [xb, zb]] = [around[i - 1], around[i]];
        if (kind === 'brick' || kind === 'stone') this.skin(kind, xa, za, xb, zb, y0, y1, tone);
        else this.panel(kind === 'concrete' ? 'concrete' : 'solid', [xa, y0, za], [xb, y0, zb], [xb, y1, zb], [xa, y1, za], tone);
      }
      if (top) this.panel('solid', [x - half, y1, z + half], [x + half, y1, z + half], [x + half, y1, z - half], [x - half, y1, z - half], tone.map((v) => v * 1.1) as Rgb);
    };
    const [kind, tone, wide] = read(look);
    const half = (wide || (kind === 'brick' || kind === 'stone' ? 0.4 : kind === 'round' ? 0.28 : 0.24)) / 2;
    let from = ground;
    if (foot) {
      const [stuff, paint, tall] = read(foot);
      from = Math.min(y1 - 0.5, this.sodAt(x, z) + (tall || 0.5));
      post(stuff, paint, half + 0.07, ground, from, true);
    }
    post(kind, tone, half, from, y1, false);
  }

  /**
   * A row of columns and what it carries, drawn where the roof of the house is, `ahead` in front of the middle of its walls: the soffit of that roof, or a gable, a flat roof or a
   * slope of its own.
   */
  private colonnade({ x0, x1, z: front, lid, at, look, foot, gable, full }: { x0: number; x1: number; z: number; lid: number | 'flat' | null; at: number[]; look: string; foot?: string | null; gable: string; full: boolean }, spec: HouseSpec, W: number, D: number, eave: number, ahead: number, trim: Rgb, roof: Rgb): void {
    const [z, wall] = [front - ahead, D - ahead * 2 - 0.4];
    const half = (Number(look.split(' ').find((t) => Number(t) > 0)) || 0.26) / 2;
    // Without anything over them where the roof reaches out that far already
    const own = !full && z > D + 0.15;
    for (const x of at) this.pillar(x, z - half - 0.02, own ? eave - 0.2 : eave - 0.05, look, foot);
    if (full || own) this.panel('solid', [x0, eave - 0.02, wall], [x1, eave - 0.02, wall], [x1, eave - 0.02, full ? D + 0.1 : z], [x0, eave - 0.02, full ? D + 0.1 : z], trim.map((v) => v * 0.85) as Rgb);
    if (!own) return;
    // The beam on them, and its sides back to the wall
    this.box(x0, eave - 0.22, z - 0.24, x1, eave, z, trim, 't');
    for (const [x, hide] of [[x0, 'tkf'], [x1 - 0.2, 'tkf']] as const) this.box(x, eave - 0.22, wall + 0.4, x + 0.2, eave, z - 0.24, trim, hide);
    if (lid === null) return this.apron(spec, x0 - 0.22, x1 + 0.22, eave + 0.02, z + 0.24, D, eave, trim, roof);
    if (lid === 'flat') return this.plane([x0 - 0.2, eave + 0.14, z + 0.24], [x1 + 0.2, eave + 0.14, z + 0.24], [x1 + 0.2, eave + 0.2, D - 0.3], [x0 - 0.2, eave + 0.2, D - 0.3], roof, trim, 0.16);
    const [mid, h, main] = [(x0 + x1) / 2, (x1 - x0) / 2, spec.pitch ?? { hip: 0.52, side: 0.6 }[spec.type as string] ?? 0.72];
    const sloped = spec.type === 'side' || spec.type === 'hip';
    const rise = Math.min(h * lid, sloped ? Math.min(D, spec.type === 'hip' ? W : 99) * main - 0.1 : spec.type === 'gable' ? Math.max(0.35, (W - Math.abs(mid)) * main - 0.1) : 9);
    const [peak, e, tip] = [eave + rise, 0.25 * (rise / h), z + 0.26];
    const back = sloped ? D - rise / main : D;
    const words = gable.split(' ');
    const kind = (words.find((w) => /^[a-z]{2}/.test(w)) ?? 'siding') as Skin;
    this.sheet(kind, [[x0, eave], [x1, eave], [mid, peak]], z, rgb(words.find((w) => w[0] === '#') ?? spec.gableColor ?? spec.wall));
    this.plane([x0 - 0.25, eave - e, back], [x0 - 0.25, eave - e, tip], [mid, peak + 0.05, tip], [mid, peak + 0.05, back], roof, trim, 0.16);
    this.plane([x1 + 0.25, eave - e, tip], [x1 + 0.25, eave - e, back], [mid, peak + 0.05, back], [mid, peak + 0.05, tip], roof, trim, 0.16);
    const pane = words.find((w) => w.length === 1);
    if (pane) this.paneAt(pane, mid, eave + rise * 0.14, z, rise * 0.52, trim);
  }

  /** How high its gable is: never higher than the roof behind it, into which it runs back where that one slopes toward the street. */
  private foreRise({ type, pitch }: HouseSpec, { x0, x1, roof, top }: { x0: number; x1: number; roof: number | 'flat' | 'lean'; top: number }, W: number, D: number, eave: number): number {
    if (typeof roof !== 'number') return 0;
    const main = pitch ?? (type === 'hip' ? 0.52 : 0.72);
    const [mid, half] = [(x0 + x1) / 2, (x1 - x0) / 2];
    return Math.min(half * roof, top < eave ? 2 : type === 'side' || type === 'hip' ? D * main - 0.1 : type === 'gable' ? Math.max(0.35, (W - Math.abs(mid)) * main - 0.1) : 9);
  }

  /** The roof of a part that stands in front of the rest. */
  private foreRoof(spec: HouseSpec, { x0, x1, z, roof: kind, top }: { x0: number; x1: number; z: number; roof: number | 'flat' | 'lean'; top: number }, W: number, D: number, eave: number, wall: Rgb, trim: Rgb, roof: Rgb, windows: boolean, raise: number): void {
    const [mid, half] = [(x0 + x1) / 2, (x1 - x0) / 2];
    const plain = !spec.gableColor && this.skinAt(spec, mid, top - 0.2, raise)[0] === 'stucco' ? this.plaster : this.wall;
    if (typeof kind === 'number') {
      const main = spec.pitch ?? (spec.type === 'hip' ? 0.52 : 0.72);
      const sloped = spec.type === 'side' || spec.type === 'hip';
      const rise = this.foreRise(spec, { x0, x1, roof: kind, top }, W, D, eave);
      const [peak, e, front] = [top + rise, 0.25 * (rise / half), z + 0.3];
      const back = spec.type === 'dutch' && top === eave ? D - 0.3 : top < eave || !sloped ? D : D - rise / main;
      const t = half / CLAP_TILE;
      const tip = tipOf(spec, 'fore');
      if (tip) {
        this.slice(plain, z, half, top, half * tip, top + rise * (1 - tip), wall, false, mid);
        this.clipped(mid, half + 0.25, top - e, peak + 0.05, front, () => back, tip, roof, trim, 0.16);
      } else {
        if (top === eave && upTo(spec)) this.gableOn(spec, spec.gableColor ? this.wall : this.bodyOf(spec), z, [[x0, top], [x1, top], [mid, peak]], raise, wall, trim);
        else this.quad(plain, [x0, top, z], [x1, top, z], [mid, peak, z], [mid, peak, z], [-t, top / CLAP_TILE, t, top / CLAP_TILE, 0, peak / CLAP_TILE, 0, peak / CLAP_TILE], wall);
        this.plane([x0 - 0.25, top - e, back], [x0 - 0.25, top - e, front], [mid, peak + 0.05, front], [mid, peak + 0.05, back], roof, trim, 0.16);
        this.plane([x1 + 0.25, top - e, front], [x1 + 0.25, top - e, back], [mid, peak + 0.05, back], [mid, peak + 0.05, front], roof, trim, 0.16);
      }
      const pane = WINDOWS[(rise > 1.5 && top === eave) || (rise > 0.7 && spec.attic === 'h') ? spec.attic ?? '' : ''];
      if (pane && isRound(spec.attic)) this.paneAt(spec.attic!, mid, top + rise * (spec.attic === 'h' && rise > 1.2 ? 0.2 : 0.1), z, rise * 0.55, trim);
      else if (pane) {
        const h = Math.min(pane[2], rise * (tip ? Math.min(0.55, 0.72 - tip) : 0.55));
        this.hung('f', mid, top + rise * 0.2, pane[1], h, pane[0], trim, 0.05, z);
        const shut = this.leafOn(spec, 'attic');
        if (shut) this.leaves(mid, top + rise * 0.2, pane[1], h, z, (half * (rise * 0.8 - h)) / rise, shut);
      }
      return;
    }
    // That of a room in the lower level stays below the windows over it
    const [low, high] = kind === 'flat' ? [top + 0.14, top + 0.24] : [top + 0.02, spec.fore![4] === 0 ? top + 0.12 + (z - D) * 0.13 : top + 0.35 + (z - D) * 0.25];
    this.plane([x0 - 0.22, low, z + 0.28], [x1 + 0.22, low, z + 0.28], [x1 + 0.22, high, D], [x0 - 0.22, high, D], roof, trim, 0.2);
    for (const [x, s] of [[x0, -1], [x1, 1]]) this.quad(plain, [x, top - 0.05, s > 0 ? z : D], [x, top - 0.05, s > 0 ? D : z], [x, high, D], [x, high, D], [0, 0, 1, 0, s > 0 ? 1 : 0, 0.4, s > 0 ? 1 : 0, 0.4], wall);
    if (!spec.roofRail || kind !== 'flat') return;
    const [rail, cell] = railOf(spec.roofRail);
    const y = top + 0.22;
    this.railing([x0 + 0.05, y, z - 0.05], [x1 - 0.05, y, z - 0.05], rail, cell, 0.95);
    for (const x of [x0 + 0.05, x1 - 0.05]) this.railing([x, y, z - 0.05], [x, y, D], rail, cell, 0.95, false);
    if (!windows && top < eave) this.hung('f', mid, y + 0.02, Math.min(1.7, half * 2 - 0.3), 2.05, 'slider', trim, 0.05, D);
  }

  /** A room upstairs in front of the wall, on top of a front room or porch, its floor at height y. */
  private roomOnTop(spec: HouseSpec, W: number, D: number, out: number, y: number, eave: number, upper: Rgb, trim: Rgb, roof: Rgb, shut: Rgb | null, body: Buf): void {
    const [from, to, , lid = 'flat', row, paint] = spec.topRoom!;
    if (out < 0.5) return;
    const [x0, x1, z, back] = [Math.max(-W, from * W), Math.min(W, to * W), D + out, D - (spec.type === 'dutch' || spec.type === 'mansard' ? 0.8 : 0.02)];
    const [mid, half, low, top] = [(x0 + x1) / 2, (x1 - x0) / 2, y - 0.32, y + 2.36];
    const [skin, buf] = paint ? [rgb(paint), this.wall] : [upper, body];
    this.side(buf, x0, z, x1, z, low, top, skin);
    this.side(buf, x1, z, x1, back, low, top, skin);
    this.side(buf, x0, back, x0, z, low, top, skin);
    this.panel('solid', [x0, low, back], [x1, low, back], [x1, low, z], [x0, low, z], trim.map((v) => v * 0.8) as Rgb);
    if (buf === this.wall) for (const [x, s] of [[x0, 1], [x1, -1]]) {
      this.hung('f', x + s * 0.05, y + 0.2, 0.1, top - y - 0.2, 'solid', trim, 0.025, z);
      this.box(Math.min(x, x - s * 0.028), y + 0.2, z - 0.1, Math.max(x, x - s * 0.028), top, z + 0.025, trim, 'tbk');
    }
    this.windowsOn(row ?? (half > 1.5 ? `1@${(mid - half * 0.45) / W} 1@${(mid + half * 0.45) / W}` : `1@${mid / W}`), y, () => z, trim, shut, W, spec, 1, top - 0.1);
    if (row !== '' && out > 1.5) for (const s of [-1, 1]) {
      const [x, u] = [s < 0 ? x0 - 0.04 : x1 + 0.04, s * 0.42];
      this.panel('win', [x, y + 0.85, D + out / 2 + u], [x, y + 0.85, D + out / 2 - u], [x, y + 2.25, D + out / 2 - u], [x, y + 2.25, D + out / 2 + u], trim);
    }
    const [a, b, edge] = [x0 - 0.25, x1 + 0.25, z + 0.28];
    if (lid === 'hip') {
      const t = Math.min(half + 0.25, edge - back);
      const h = top + 0.12 + t * 0.4;
      this.plane([a, top + 0.12, edge], [b, top + 0.12, edge], [b - t, h, edge - t], [a + t, h, edge - t], roof, trim, 0.14);
      this.plane([a, top + 0.12, back], [a, top + 0.12, edge], [a + t, h, edge - t], [a + t, h, back], roof, trim, 0.14);
      this.plane([b, top + 0.12, edge], [b, top + 0.12, back], [b - t, h, back], [b - t, h, edge - t], roof, trim, 0.14);
      this.box(a + 0.05, top - 0.02, back, b - 0.05, top, edge - 0.05, trim.map((v) => v * 0.8) as Rgb, 'tklrf');
    } else if (typeof lid === 'number') {
      const [rise, t] = [half * lid, half / CLAP_TILE];
      this.quad(buf, [x0, top, z], [x1, top, z], [mid, top + rise, z], [mid, top + rise, z], [-t, 0, t, 0, 0, rise / CLAP_TILE, 0, rise / CLAP_TILE], skin);
      for (const s of [-1, 1]) {
        const [p, q]: V3[] = [[mid + s * (half + 0.25), top - 0.25 * lid, back], [mid + s * (half + 0.25), top - 0.25 * lid, edge]];
        const [r, m]: V3[] = [[mid, top + rise + 0.05, edge], [mid, top + rise + 0.05, back]];
        if (s < 0) this.plane(p, q, r, m, roof, trim, 0.14);
        else this.plane(q, p, m, r, roof, trim, 0.14);
      }
    } else {
      const high = lid === 'lean' ? Math.max(top + 0.2, Math.min(eave - 0.05, top + out * 0.35)) : top + 0.24;
      this.plane([a, top + 0.16, edge], [b, top + 0.16, edge], [b, high, back], [a, high, back], roof, trim, 0.18);
      if (high > top + 0.3) for (const [x, s] of [[x0, -1], [x1, 1]]) this.quad(buf, [x, top, s > 0 ? z : back], [x, top, s > 0 ? back : z], [x, high, back], [x, high, back], [0, 0, 1, 0, s > 0 ? 1 : 0, 0.4, s > 0 ? 1 : 0, 0.4], skin);
    }
  }

  /** Two rows of solar panels on the slope at that side or the one that faces south most, or lying on a flat roof. */
  private solarOn({ type, dormer, dormers, gables, roofDormers, pitch, sideDormers }: HouseSpec, W: number, D: number, eave: number, top: number, uneven: ReturnType<typeof unevenRoof>, [side, from, to]: [RoofSide?, number?, number?] = []): void {
    if (this.detail.off || type === 'mansard') return;
    // Which way is south, for the slopes this roof has
    const middle = this.at([0, 0, 0])[2];
    const south = (x: number, z: number): number => this.at([x, 0, z])[2] - middle;
    let front = south(0, 1) >= 0 && !(type === 'side' && (dormer || dormers)) && !gables && !roofDormers ? 1 : -1;
    let right = south(1, 0) >= 0 ? 1 : -1;
    const ahead = side === 'front' || side === 'back';
    // A side that this kind of roof does not have counts for nothing
    const given = side !== undefined && (type === 'hip' || type === 'flat' || ahead === (type === 'side' || type === 'dutch'));
    if (given && ahead) front = side === 'front' ? 1 : -1;
    else if (given) right = side === 'right' ? 1 : -1;
    else if (sideDormers && sideDormers !== 'none' && (type === 'gable' || type === 'gambrel')) {
      const busy = (s: number): boolean => sideDormers.reduce((n, [side, from, to]) => n + (side === (s < 0 ? 'right' : 'left') ? 0 : to - from), 0) > D * 0.7;
      if (busy(right)) right = -right;
      if (busy(right)) return;
    }
    const across = given ? ahead : type === 'side' || type === 'dutch' || (type === 'hip' && W > D) ? true : type === 'hip' && Math.abs(W - D) < 0.6 ? Math.abs(south(0, 1)) > Math.abs(south(1, 0)) : type === 'flat' && W > D;
    const [along, deep, s] = across ? [W, D, front] : [D, W, right];
    // From t = 0 at the edge of the roof to 1 at its ridge
    const [t0, t1] = type === 'gambrel' ? [0.1, 0.9] : [0.18, type === 'hip' ? 0.68 : 0.88];
    const wide = type === 'dutch' ? dutchRoof(pitch, D, eave) : null;
    const [low, high] = wide ? [wide.lid, top] : type === 'gambrel' ? [eave + 2.35, top] : [uneven ? uneven.edge(s) : eave, top];
    const reach = wide ? wide.wall : type === 'gambrel' ? deep * 0.74 : type === 'hip' ? deep + 0.5 : deep;
    const spot = (u: number, t: number): V3 => {
      const out = uneven ? uneven.at + (s * reach - uneven.at) * (1 - t) : s * reach * (1 - t);
      const y = type === 'flat' ? eave + 0.42 : low + (high - low) * t + 0.14;
      return across ? [u * s, y, out] : [out, y, -u * s];
    };
    const span = given && from !== undefined && to !== undefined;
    const half = span ? ((to - from) / 2) * along : (type === 'hip' ? Math.max(1.6, along - deep * 0.55) : along) * 0.78;
    const mid = span ? ((from + to) / 2) * along * s : 0;
    const n = span ? Math.max(1, Math.round((half * 2) / 2.15)) : Math.max(1, Math.min(5, Math.floor((half * 2) / 2.15)));
    const w = Math.min(2.15, (half * 2) / n);
    for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
      const [a, b] = [mid + (i - n / 2) * w, mid + (i + 1 - n / 2) * w];
      const [c, d] = [t0 + ((t1 - t0) * row) / 2, t0 + ((t1 - t0) * (row + 1)) / 2];
      this.panel('solar', spot(a, c), spot(b, c), spot(b, d), spot(a, d), [1, 1, 1]);
    }
  }

  /** A roof whose two slopes differ, and what of the walls shows above the lower one of its edges. */
  private unevenOn({ H, at, top, edge }: NonNullable<ReturnType<typeof unevenRoof>>, along: boolean, W: number, D: number, eave: number, over: number, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb, front?: (outline: V2[]) => void): void {
    const L = along ? W : D;
    /** A point by how far across the ridge it is, its height, and how far along it. */
    const p = (u: number, y: number, v: number): V3 => (along ? [-v, y, u] : [u, y, v]);
    const o = over * 0.7;
    const far = L + (along ? over : over);
    for (const s of [1, -1]) {
      const m = (top - edge(s)) / (H - s * at);
      const [low, lid] = [edge(s) - o * m, top + 0.06];
      this.plane(p(s * (H + o), low, s * far), p(s * (H + o), low, -s * far), p(at, lid, -s * far), p(at, lid, s * far), roof, trim, 0.2);
      if (edge(s) > eave) {
        const [a, b] = [p(s * H, 0, s * L), p(s * H, 0, -s * L)];
        this.side(body, a[0], a[2], b[0], b[2], eave, edge(s), wall);
      }
    }
    // Where the slope of the lower side is as high as the edge of the other one
    const from = (s: number): number => (edge(s) < eave ? s * (H - ((eave - edge(s)) * (H - s * at)) / (top - edge(s))) : s * H);
    const outline: V2[] = [[from(-1), eave], [from(1), eave], ...(edge(1) > eave ? [[H, edge(1)]] as V2[] : []), [at, top], ...(edge(-1) > eave ? [[-H, edge(-1)]] as V2[] : [])];
    const t = body === this.brick ? BRICK_TILE : CLAP_TILE;
    for (const s of [1, -1]) {
      if (front && s > 0 && !along) {
        front(outline);
        continue;
      }
      const q = outline.map(([u, y]): [V3, V2] => [p(u, y, s * L), [(s * u) / t, y / t]]);
      if (s < 0) q.reverse();
      const four = [q[0], q[1], q[2], q[3] ?? q[2]];
      this.quad(body, four[0][0], four[1][0], four[2][0], four[3][0], four.flatMap((e) => e[1]), wall);
    }
  }

  /** The barn roof of Dutch colonials with its ridge along the street, and a long dormer in front and behind. Returns the height of the ridge. */
  private dutchOn(spec: HouseSpec, W: number, D: number, eave: number, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb, join?: Join): number {
    const { m, steep, bend: [bz, by], top, wall: zf, sill, lid } = dutchRoof(spec.pitch, D, eave);
    // The walls end a little below the slopes
    const foot = eave - 0.14 + steep * 0.3;
    for (const s of [-1, 1]) if (join?.side !== s) {
      this.slice(body, s * W, D, eave, D, foot, wall, true);
      this.slice(body, s * W, D, foot, bz, by - 0.04, wall, true);
      this.slice(body, s * W, bz, by - 0.04, 0, top - 0.02, wall, true);
    }
    const span = dormerSpan(spec, W);
    const [l, r] = [-1, 1].map((s) => s * W + (join?.side === s ? s * 0.1 : s * 0.22));
    const lip = eave - 0.26;
    for (const s of [1, -1]) {
      const p = (x: number, y: number, z: number): V3 => [s * x, y, s * z];
      const [a, b] = s > 0 ? [l, r] : [-r, -l];
      const high = (z: number): number => top + 0.05 - m * z;
      this.plane(p(a, eave - 0.1, D + 0.3), p(b, eave - 0.1, D + 0.3), p(b, by + 0.02, bz), p(a, by + 0.02, bz), roof, trim, 0.16);
      this.plane(p(a, high(bz + 0.08), bz + 0.08), p(b, high(bz + 0.08), bz + 0.08), p(b, high(0), 0), p(a, high(0), 0), roof, trim, 0.14);
      // Boxed eaves
      this.panel('solid', p(a, lip, D), p(b, lip, D), p(b, lip, D + 0.3), p(a, lip, D + 0.3), trim.map((v) => v * 0.8) as Rgb);
      for (const x of [a, b]) this.panel('solid', p(x, lip, D), p(x, lip, D + 0.3), p(x, eave - 0.1, D + 0.3), p(x, foot, D), this.fascia ?? trim);
      if (!span) continue;
      const [x0, x1] = s > 0 ? span : [-span[1], -span[0]];
      const [y0, t] = [sill - 0.06, body === this.brick ? BRICK_TILE : CLAP_TILE];
      this.quad(body, p(x0, y0, zf), p(x1, y0, zf), p(x1, lid, zf), p(x0, lid, zf), [x0 / t, y0 / t, x1 / t, y0 / t, x1 / t, lid / t, x0 / t, lid / t], wall);
      const [e, f, g]: V2[] = [[zf, y0], [zf, lid], [bz, by]];
      for (const x of [x0, x1]) {
        const [c, d] = x === x1 ? [e, g] : [g, e];
        this.quad(body, p(x, c[1], c[0]), p(x, d[1], d[0]), p(x, f[1], f[0]), p(x, f[1], f[0]), [c, d, f, f].flatMap(([z, y]) => [z / t, y / t]), wall);
      }
      const out = zf + 0.26;
      this.plane(p(x0 - 0.16, high(out), out), p(x1 + 0.16, high(out), out), p(x1 + 0.16, high(bz + 0.08), bz + 0.08), p(x0 - 0.16, high(bz + 0.08), bz + 0.08), roof, trim, 0.14);
    }
    if (spec.roofDormers) this.dormersOn(spec, W, W, D + 0.3, eave - 0.1, steep, top - 0.1, false, body, wall, trim, roof, (y) => (y < by ? bz + (by - y) / steep : Math.max(0, (top - y) / m)));
    return top;
  }

  /** Boards on the walls of a half-timbered house: around each floor, upright between its windows, and slanted ones in the outer fields and the gable. */
  private timbers(spec: HouseSpec, W: number, D: number, raise: number, eave: number, floors: number, wallAt: (x: number, level: 1 | 2) => number, doorX: number, fore?: { x0: number; x1: number; z: number; roof: number | 'flat' | 'lean'; top: number }): void {
    if (this.detail.off) return;
    const [where, tone] = spec.timber!;
    const c = rgb(tone);
    /** A board from one point to another, `w` wide. */
    const board = (x0: number, y0: number, x1: number, y1: number, z: number, w = 0.15): void => {
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.3) return;
      const [ox, oy] = [((y1 - y0) / L) * (w / 2), (-(x1 - x0) / L) * (w / 2)];
      this.panel('solid', [x0 - ox, y0 - oy, z], [x0 + ox, y0 + oy, z], [x1 + ox, y1 + oy, z], [x1 - ox, y1 - oy, z], c);
    };
    for (let k = 0; k < floors; k++) {
      if (!names(where, k)) continue;
      const [y0, y1] = [raise + k * FLOOR + 0.1, Math.min(eave - 0.08, raise + (k + 1) * FLOOR + 0.02)];
      // What the boards go around: windows, and doors on the living floor
      const busy = (spec.front?.[k] ?? '').split(' ').flatMap((t): V2[] => (WINDOWS[t[0]] || t[0] === 'B' ? [[Number(t.slice(2)) * W, (WINDOWS[t[0]]?.[1] ?? 2.3) / 2 + 0.14]] : []));
      if (!k) busy.push([doorX, 0.75]);
      const n = Math.max(2, Math.round((W * 2) / 1.7));
      const free = (a: number, b: number): boolean => busy.every(([x, half]) => b < x - half || a > x + half);
      const level = k ? 2 : 1;
      for (const y of [y0, y1]) for (let i = 0; i < 2; i++) {
        const [a, b] = [i * W - W, i * W];
        const [za, zb] = [wallAt(a + 0.05, level), wallAt(b - 0.05, level)];
        if (za === zb) board(a, y, b, y, za + 0.03);
      }
      for (let i = 0; i <= n; i++) {
        const x = Math.max(0.08 - W, Math.min(W - 0.08, ((i * 2) / n - 1) * W));
        if (free(x - 0.1, x + 0.1)) board(x, y0, x, y1, wallAt(x, level) + 0.032);
        // Slanted in the fields without a window
        const next = x + (W * 2) / n;
        if (i < n && free(x, next) && wallAt((x + next) / 2, level) > D - 0.5) board(x < 0 ? x : next, y0, x < 0 ? next : x, y1, wallAt((x + next) / 2, level) + 0.028, 0.12);
      }
    }
    if (!names(where, 'attic')) return;
    const gables: [number, number, number, number, number][] = spec.type === 'gable' && !spec.saltbox && !spec.ridge ? [[0, W, eave, eave + W * (spec.pitch ?? 0.72), D]] : [];
    if (fore && typeof fore.roof === 'number') gables.push([(fore.x0 + fore.x1) / 2, (fore.x1 - fore.x0) / 2, fore.top, fore.top + ((fore.x1 - fore.x0) / 2) * fore.roof, fore.z]);
    for (const [x, half, low, top, z] of gables) {
      const at = (u: number): number => low + (top - low) * (1 - Math.abs(u)) - 0.12;
      board(x - half + 0.1, low + 0.1, x + half - 0.1, low + 0.1, z + 0.03);
      for (const u of half > 3 ? [-0.62, -0.3, 0.3, 0.62] : [-0.42, 0.42]) board(x + u * half, low + 0.1, x + u * half, at(u), z + 0.032);
      for (const s of [-1, 1]) board(x + s * half * (half > 3 ? 0.62 : 0.8), low + 0.1, x + s * half * (half > 3 ? 0.36 : 0.44), at(half > 3 ? 0.42 : 0.5), z + 0.028, 0.12);
    }
  }

  /** Returns the height of the highest point. */
  private roofOn(spec: HouseSpec, W: number, D: number, eave: number, over: number, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb, R: () => number, raise: number, wallAt: (x: number) => number, join?: Join): number {
    /** How much the tips of the main gables are cut off. */
    const tip = tipOf(spec, 'roof');
    const holes = this.holesIn(spec, W, eave);
    const shut = this.leafOn(spec, 'attic');
    /** The windows in the gable, for more than one side by side their letters. `half` tells how wide it is at some height. */
    const attic = (y: number, z: number, kind: string, lid = 99, half?: (y: number) => number): void => {
      const w = WINDOWS[kind];
      if (!w && kind.length > 1 && !uneven) {
        const row = [...kind].filter((c) => WINDOWS[c]);
        const each = Math.max(...row.map((c) => WINDOWS[c][1])) + (shut ? 0.82 : 0.4);
        row.forEach((c, i) => {
          const [cell, pw, ph] = WINDOWS[c];
          const [x, h] = [(i - (row.length - 1) / 2) * each, Math.min(ph, 1.25, Math.max(0.5, lid - y))];
          if (isRound(c)) return this.paneAt(c, x, y, z, h, trim);
          this.hung('f', x, y, pw, h, cell, trim, 0.05, z);
          if (shut) this.leaves(x, y, pw, h, z, Math.min(each / 2, (half?.(y + h) ?? 9) - Math.abs(x)), shut);
        });
        return;
      }
      if (!w) return;
      if (uneven) return this.hung('f', uneven.at, y, w[1], Math.min(w[2], 1.25), w[0], trim, 0.05, z);
      if (kind === 'o') return this.fan(0, y + 0.4, z, 0.4, 0.4, trim, true);
      if (kind === 'h') return this.lunette(0, y + 0.1, z, 0.65, trim);
      const h = Math.min(w[2], 1.25, Math.max(0.5, lid - y));
      this.hung('f', 0, y, w[1], h, w[0], trim, 0.05, z);
      if (shut && !isRound(kind) && kind !== 'v') this.leaves(0, y, w[1], h, z, half?.(y + h) ?? 9, shut);
      if (kind === 'r') this.fan(0, y + 1.2, z, w[1] / 2, w[1] / 2, trim);
      if (names(spec.awnings?.[0], 'attic')) this.awning(spec.awnings!, [-w[1] / 2 - 0.12, z], [w[1] / 2 + 0.12, z], y + h + 0.15, 0.5, 0.6);
    };
    const uneven = unevenRoof(spec, W, D, eave);
    /** Where the windows of the main gable are: on the panels that go up to the roof. */
    const F = upTo(spec) ? flushAt(wallAt, uneven?.at ?? 0, D) : D;
    if (uneven) {
      this.unevenOn(uneven, spec.type === 'side', W, D, eave, over, body, wall, trim, roof, upTo(spec) ? (outline) => this.gableOn(spec, body, D, outline, raise, wall, trim, wallAt) : undefined);
      if (spec.type === 'gable' && spec.attic) attic(eave + (uneven.top - eave) * (spec.attic === 'v' ? 0.52 : 0.18), F, spec.attic);
      if (spec.type === 'side' && spec.roofDormers) {
        const [z, m] = [D + over * 0.7, (uneven.top - eave) / (D - uneven.at)];
        this.dormersOn(spec, W, W + over, z, eave + 0.06 - over * 0.7 * m, m, uneven.top + 0.06, false, body, wall, trim, roof);
      }
      return uneven.top;
    }
    if (spec.type === 'dutch') return this.dutchOn(spec, W, D, eave, body, wall, trim, roof, join);
    if (spec.type === 'gable') {
      const pitch = spec.pitch ?? 0.72;
      const top = eave + W * pitch;
      const e = eave - over * 0.7 * pitch;
      const x = W + over * 0.7;
      if (tip) {
        const lid = top - W * tip * pitch;
        for (const z of [D, -D]) if (z > 0 && holes.length) this.openGable(spec, body, z, [[-W, eave], [W, eave], [W * tip, lid], [-W * tip, lid]], holes, raise, wall, trim, wallAt);
        else if (z > 0 && upTo(spec)) this.gableOn(spec, body, z, [[-W, eave], [W, eave], [W * tip, lid], [-W * tip, lid]], raise, wall, trim, wallAt);
        else this.slice(body, z, W, eave, W * tip, lid, wall);
        this.clipped(0, x, e, top + 0.06, D + over, () => 0, tip, roof, trim, 0.2, true);
        if (spec.attic) attic(eave + (lid - eave) * (spec.attic === 'v' ? 0.5 : 0.24), F, spec.attic, lid - 0.12, (y) => (top - y) / pitch);
        if (spec.dormer && !spec.sideDormers) this.shedDormer(spec, R() < 0.5 ? -1 : 1, W, D, eave, pitch, body, wall, trim, roof);
        return top;
      }
      if (holes.length) this.openGable(spec, body, D, [[-W, eave], [W, eave], [0, top]], holes, raise, wall, trim, wallAt);
      else if (upTo(spec)) this.gableOn(spec, body, D, [[-W, eave], [W, eave], [0, top]], raise, wall, trim, wallAt);
      else this.slice(body, D, W, eave, 0, top, wall);
      this.slice(body, -D, W, eave, 0, top, wall);
      const [left, right] = [flush(spec, -1, D), flush(spec, 1, D)];
      if (left.length) this.notched(-1, left, W, D + over, x, top + 0.06, (top + 0.06 - e) / x, roof, trim);
      else this.plane([-x, e, -D - over], [-x, e, D + over], [0, top + 0.06, D + over], [0, top + 0.06, -D - over], roof, trim, 0.2);
      if (right.length) this.notched(1, right, W, D + over, x, top + 0.06, (top + 0.06 - e) / x, roof, trim);
      else this.plane([x, e, D + over], [x, e, -D - over], [0, top + 0.06, -D - over], [0, top + 0.06, D + over], roof, trim, 0.2);
      if (spec.attic) attic(eave + (top - eave) * (spec.attic === 'v' ? 0.52 : 0.18), F, spec.attic, 99, (y) => (top - y) / pitch);
      if (spec.dormer && !spec.sideDormers) this.shedDormer(spec, R() < 0.5 ? -1 : 1, W, D, eave, pitch, body, wall, trim, roof);
      return top;
    }
    if (spec.type === 'gambrel') {
      const [bx, by] = [W * 0.74, eave + 2.35];
      const top = by + bx * 0.52;
      for (const z of [D, -D]) {
        if (z > 0 && holes.length) {
          this.openGable(spec, body, z, [[-W, eave], [W, eave], [bx, by], [0, top], [-bx, by]], holes, raise, wall, trim, wallAt);
          continue;
        }
        if (z > 0 && upTo(spec)) {
          this.gableOn(spec, body, z, [[-W, eave], [W, eave], [bx, by], [0, top], [-bx, by]], raise, wall, trim, wallAt);
          continue;
        }
        this.slice(body, z, W, eave, bx, by, wall);
        this.slice(body, z, bx, by, 0, top, wall);
      }
      const zf = D + over * 0.7;
      const x = W + 0.24;
      this.plane([-x, eave - 0.3, -zf], [-x, eave - 0.3, zf], [-bx - 0.05, by + 0.05, zf], [-bx - 0.05, by + 0.05, -zf], roof, trim, 0.2);
      this.plane([x, eave - 0.3, zf], [x, eave - 0.3, -zf], [bx + 0.05, by + 0.05, -zf], [bx + 0.05, by + 0.05, zf], roof, trim, 0.2);
      this.plane([-bx - 0.09, by, -zf], [-bx - 0.09, by, zf], [0, top + 0.06, zf], [0, top + 0.06, -zf], roof, trim, 0.2);
      this.plane([bx + 0.09, by, zf], [bx + 0.09, by, -zf], [0, top + 0.06, -zf], [0, top + 0.06, zf], roof, trim, 0.2);
      if (spec.attic) attic(by + 0.1, F, spec.attic, 99, (y) => (top - y) / 0.52);
      return top;
    }
    if (spec.type === 'mansard') {
      // Steep shingled walls with dormer windows, then a nearly flat top
      const [lean, h] = [0.62, 2.55];
      const [o, y1] = [0.3, eave + h];
      const ring: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
      ring.forEach(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % 4];
        const [a, b, c, d]: V3[] = [[ax * (W + o), eave - 0.02, az * (D + o)], [bx * (W + o), eave - 0.02, bz * (D + o)], [bx * (W - lean), y1, bz * (D - lean)], [ax * (W - lean), y1, az * (D - lean)]];
        if (!spec.slopes?.[0]) return this.plane(a, b, c, d, roof, trim, 0.2);
        // Boards on the slope, with an edge below them
        const [L, H, side] = [Math.hypot(b[0] - a[0], b[2] - a[2]) / CLAP_TILE, Math.hypot(h, lean + o) / CLAP_TILE, (lean + o) / CLAP_TILE];
        this.quad(this.wall, a, b, c, d, [0, 0, L, 0, L - side, H, side, H], rgb(spec.slopes[0]));
        const dn = (p: V3, k = 0): V3 => [p[0] - Math.sign(p[0]) * k, p[1] - 0.2, p[2] - Math.sign(p[2]) * k];
        this.panel('solid', dn(a), dn(b), b, a, this.fascia ?? trim);
        this.panel('solid', dn(b), dn(a), dn(a, o), dn(b, o), trim.map((v) => v * 0.8) as Rgb);
      });
      const cap = spec.slopes?.[1];
      if (cap) {
        const [w, d, y] = [W - lean + 0.32, D - lean + 0.32, y1 + 0.1];
        const k = Math.min(w, d);
        for (const [i, [ax, az]] of ring.entries()) {
          const [bx, bz] = ring[(i + 1) % 4];
          this.plane([ax * w, y, az * d], [bx * w, y, bz * d], [bx * (w - k), y + k * cap, bz * (d - k)], [ax * (w - k), y + k * cap, az * (d - k)], roof, trim, 0.16);
        }
      }
      const [peak, frame] = [cap ? y1 + 0.1 + (Math.min(W, D) - lean + 0.32) * cap : y1, spec.dormerColor ? rgb(spec.dormerColor) : trim];
      /** A small pointed roof on one of its dormers, as seen from the side it is on. */
      const point = (x: number, y: number, z: number, half = 0.62, on = spec.slopes?.[2] === 'gable'): void => {
        if (!on) return;
        const up = (half / 0.62) * 0.36;
        this.quad(this.detail, [x - half, y, z + 0.01], [x + half, y, z + 0.01], [x, y + up, z + 0.01], [x, y + up, z + 0.01], this.cell('solid'), frame);
        for (const s of [-1, 1]) this.quad(this.roof, [x + s * (half + 0.1), y - 0.05, s < 0 ? z - 0.8 : z + 0.12], [x + s * (half + 0.1), y - 0.05, s < 0 ? z + 0.12 : z - 0.8], [x, y + (up + 0.06), s < 0 ? z + 0.12 : z - 0.8], [x, y + (up + 0.06), s < 0 ? z - 0.8 : z + 0.12], [0, 0, 0.4, 0, 0.4, 0.4, 0, 0.4], roof);
      };
      this.box(-W + lean - 0.18, y1 - 0.02, -D + lean - 0.18, W - lean + 0.18, y1 + 0.14, D - lean + 0.18, trim, 'b');
      // Those that differ from the usual three, some of them wide
      for (const [at, wide, kind, what, color, , tall] of spec.roofDormers ?? []) {
        const [half, z, y, h] = [wide / 2, D - 0.04, eave + 0.4, Math.min(tall ?? 1.75, 2.1)];
        const x = Math.max(half - W + 0.3, Math.min(W - half - 0.3, at * W));
        this.box(x - half, y, D - 0.8, x + half, y + h, z, color ? rgb(color) : frame, 'k');
        if (kind === 'gable') point(x, y + h, z, half, true);
        else this.box(x - half - 0.1, y + h, D - 0.8, x + half + 0.1, y + h + 0.1, z + 0.12, this.fascia ?? trim, 'k');
        const panes = [...(what ?? '1'.repeat(wide < 1.75 ? 1 : wide < 2.7 ? 2 : 3))].filter((c) => WINDOWS[c]);
        const each = (wide - 0.16) / Math.max(1, panes.length);
        panes.forEach((c, i) => {
          const [u, w] = [x + (i - (panes.length - 1) / 2) * each, Math.min(WINDOWS[c][1], each - 0.05)];
          if (c === 'r' || names(spec.arches, 'dormers')) this.archTop(u, y + 0.12, Math.min(0.95, w), y + h - 0.06, z, trim);
          else this.hung('f', u, y + 0.12, w, Math.min(WINDOWS[c][2], h - 0.24), WINDOWS[c][0], trim, 0.03, z);
        });
      }
      if (spec.dormer === 'none') return peak;
      const n = spec.dormers;
      const row = n ? (spec.front?.[spec.floors - 1] ?? '').split(' ').filter(Boolean) : [];
      const across = spec.roofDormers ? [] : row.length ? row.map((t) => Number(t.split('@')[1])) : n ? Array.from({ length: n }, (_, i) => (n === 1 ? 0 : (i / (n - 1) - 0.5) * [0, 0.9, 1.15, 1.36][n - 1])) : W > 3.4 ? [-0.56, 0, 0.56] : [-0.42, 0.42];
      for (const t of across) {
        const x = t * W;
        this.box(x - 0.62, eave + 0.4, D - 0.75, x + 0.62, eave + 2.15, D - 0.04, frame, 'k');
        this.hung('f', x, eave + 0.52, 1.0, 1.45, 'win', trim, 0.03, D - 0.04);
        point(x, eave + 2.15, D - 0.04);
      }
      for (const s of [-1, 1]) for (const z of [D * 0.4, -D * 0.4]) {
        const [xa, xb] = s > 0 ? [W - 0.75, W - 0.04] : [-W + 0.04, -W + 0.75];
        this.box(xa, eave + 0.4, z - 0.6, xb, eave + 2.1, z + 0.6, frame, s > 0 ? 'l' : 'r');
        this.hung(s > 0 ? 'r' : 'l', z, eave + 0.52, 0.95, 1.4, 'winBlind', trim, -0.01);
        if (spec.slopes?.[2] === 'gable') {
          const f = this.turnTo(s as -1 | 1);
          point(-s * z, eave + 2.1, W - 0.04);
          this.f = f;
        }
      }
      return peak;
    }
    if (spec.type === 'side') {
      const pitch = spec.pitch ?? 0.6;
      const top = eave + D * pitch;
      // The end toward the rest of the house shows where that has a lower ridge
      const shows = !!join && this.y0 + top > join.peak + 0.15;
      if (join?.side !== 1 || shows) this.slice(body, W, D, eave, D * tip, top - D * tip * pitch, wall, true);
      if (join?.side !== -1 || shows) this.slice(body, -W, D, eave, D * tip, top - D * tip * pitch, wall, true);
      const e = eave - over * 0.8 * pitch;
      const z = D + over * 0.8;
      if (spec.roofDormers) this.dormersOn(spec, W, W + over, z, e, (top + 0.06 - e) / z, top + 0.06, false, body, wall, trim, roof);
      if (join || spec.gables || tip || gapsIn(spec, W).length) this.ridge(spec, W, D, W + over, z, e, (top + 0.06 - e) / z, eave, trim, roof, raise, wallAt, join);
      else {
        this.plane([-W - over, e, z], [W + over, e, z], [W + over, top + 0.06, 0], [-W - over, top + 0.06, 0], roof, trim, 0.2);
        this.plane([W + over, e, -z], [-W - over, e, -z], [-W - over, top + 0.06, 0], [W + over, top + 0.06, 0], roof, trim, 0.2);
      }
      const small = Math.min(spec.dormers ?? 0, Math.floor(W / 1.6));
      if (spec.dormerColor) [body, wall] = [this.wall, rgb(spec.dormerColor)];
      const shut = this.leafOn(spec, 'dormers');
      for (let i = 0; i < small; i++) {
        const x = small === 1 ? 0 : (-0.55 + (i * 1.1) / (small - 1)) * W;
        const [dw, zf, rise] = [0.72, D * 0.76, 0.62];
        const y0 = eave + (D - zf) * pitch - 0.05;
        const y1 = Math.min(y0 + 1.3, top - 0.35);
        const back = (y: number): number => Math.max(0, D - (y - eave) / pitch);
        this.side(body, x - dw, zf, x + dw, zf, y0, y1, wall);
        const cut = tipOf(spec, 'dormers');
        if (cut) this.slice(body, zf, dw, y1, dw * cut, y1 + rise * (1 - cut), wall, false, x);
        else this.quad(body, [x - dw, y1, zf], [x + dw, y1, zf], [x, y1 + rise, zf], [x, y1 + rise, zf], [0, 0, 1.6, 0, 0.8, 0.7, 0.8, 0.7], wall);
        for (const s of [-1, 1]) {
          const [a, c, t]: V3[] = [[x + s * dw, y0, zf], [x + s * dw, y1, zf], [x + s * dw, y1, back(y1)]];
          if (s > 0) this.quad(body, a, t, t, c, [0, 0, 1, 1, 1, 1, 0, 1], wall);
          else this.quad(body, t, a, c, t, [1, 1, 0, 0, 0, 1, 1, 1], wall);
        }
        const [lo, hi] = [y1 - 0.08, y1 + rise + 0.05];
        if (cut) this.clipped(x, dw + 0.16, lo, hi, zf + 0.2, back, cut, roof, trim, 0.11);
        else {
          this.plane([x - dw - 0.16, lo, back(lo)], [x - dw - 0.16, lo, zf + 0.2], [x, hi, zf + 0.2], [x, hi, back(hi)], roof, trim, 0.11);
          this.plane([x + dw + 0.16, lo, zf + 0.2], [x + dw + 0.16, lo, back(lo)], [x, hi, back(hi)], [x, hi, zf + 0.2], roof, trim, 0.11);
        }
        if (names(spec.arches, 'dormers')) this.archTop(x, y0 + 0.2, 0.86, y1 + 0.12, zf, trim);
        else this.hung('f', x, y0 + 0.2, 0.86, Math.max(0.5, y1 - y0 - 0.28), 'win', trim, 0.04, zf);
        if (shut) this.leaves(x, y0 + 0.2, 0.86, Math.max(0.5, y1 - y0 - 0.28), zf, dw + 0.07, shut);
      }
      if (spec.dormer && !small) {
        const full = spec.dormer === 'full';
        const dw = full ? W - 0.3 : Math.min(W * 0.62, 2.6);
        const [zf, zb] = [D * (full ? 0.86 : 0.78), D * 0.02];
        const y0 = eave + (D - zf) * pitch - 0.05;
        const y1 = Math.min(y0 + 1.75, top - 0.12);
        this.side(body, -dw, zf, dw, zf, y0, y1, wall);
        for (const s of [-1, 1]) {
          const a: V3 = [s * dw, y0, zf];
          const c: V3 = [s * dw, y1, zf];
          const t: V3 = [s * dw, y1, zb];
          if (s > 0) this.quad(body, a, t, t, c, [0, 0, 1, 1, 1, 1, 0, 1], wall);
          else this.quad(body, t, a, c, t, [1, 1, 0, 0, 0, 1, 1, 1], wall);
        }
        this.plane([-dw - 0.2, y1, zf + 0.25], [dw + 0.2, y1, zf + 0.25], [dw + 0.2, Math.min(top + 0.1, y1 + 0.45), zb], [-dw - 0.2, Math.min(top + 0.1, y1 + 0.45), zb], roof, trim, 0.14);
        for (const x of full && dw > 3 ? [-dw * 0.66, 0, dw * 0.66] : dw > 1.6 ? [-dw * 0.45, dw * 0.45] : [0]) this.hung('f', x, y0 + 0.28, dw > 1.6 ? 1.5 : 1.3, Math.min(1.25, y1 - y0 - 0.4), 'winPair', trim, 0.05, zf);
      }
      return top;
    }
    if (spec.type === 'hip') {
      const pitch = spec.pitch ?? 0.52;
      const o = 0.5;
      const [w, d] = [W + o, D + o];
      const h = (join ? d : Math.min(w, d)) * pitch;
      const e = eave - 0.06;
      const [rx, rz] = [Math.max(0, w - d), join ? 0 : Math.max(0, d - w)];
      const p = (x: number, z: number): V3 => [x, e, z];
      const q = (sx: number, sz: number): V3 => [sx * rx, e + h, sz * rz];
      if (join || spec.gables || gapsIn(spec, W).length) this.ridge(spec, W, D, w, d, e, pitch, eave, trim, roof, raise, wallAt, join);
      else {
        this.plane(p(-w, d), p(w, d), q(1, 1), q(-1, 1), roof, trim, 0.22);
        this.plane(p(w, d), p(w, -d), q(1, -1), q(1, 1), roof, trim, 0.22);
        this.plane(p(w, -d), p(-w, -d), q(-1, -1), q(1, -1), roof, trim, 0.22);
        this.plane(p(-w, -d), p(-w, d), q(-1, 1), q(-1, -1), roof, trim, 0.22);
      }
      if (spec.roofDormers) this.dormersOn(spec, W, w, d, e, pitch, e + h, !join, body, wall, trim, roof);
      if (spec.dormer) {
        const [dw, dh] = [0.95, 1.05];
        if (spec.dormerColor) [body, wall] = [this.wall, rgb(spec.dormerColor)];
        const back = Math.min(1.5, (d * h) / Math.max(h, 0.1) * 0.35);
        const y0 = e + back * (h / (d - rz)) - 0.05;
        const zf = d - back;
        this.side(body, -dw, zf, dw, zf, y0, y0 + dh, wall);
        const zb = zf - (dh + 0.1) / (h / (d - rz));
        this.side(body, dw, zf, dw, zb, y0, y0 + dh, wall);
        this.side(body, -dw, zb, -dw, zf, y0, y0 + dh, wall);
        const [y1, ov, hh] = [y0 + dh, 0.24, 0.5];
        this.plane([-dw - ov, y1, zf + ov], [dw + ov, y1, zf + ov], [0, y1 + hh, zf - dw], [0, y1 + hh, zf - dw], roof, trim, 0.12);
        this.plane([dw + ov, y1, zf + ov], [dw + ov, y1, zb], [0, y1 + hh, zb], [0, y1 + hh, zf - dw], roof, trim, 0.12);
        this.plane([-dw - ov, y1, zb], [-dw - ov, y1, zf + ov], [0, y1 + hh, zf - dw], [0, y1 + hh, zb], roof, trim, 0.12);
        this.hung('f', 0, y0 + 0.24, 1.35, 0.72, 'winSmall', trim, 0.05, zf);
      }
      return e + h;
    }
    if (spec.slant) {
      const s = spec.slant === 'right' ? 1 : -1;
      const [h, x, o, y0] = [2 * W * (spec.pitch ?? 0.25), W + 0.35, D + over, eave + 0.02];
      const m = h / (2 * W);
      const [low, top] = [y0 - 0.35 * m, eave + h + 0.35 * m + 0.05];
      for (const z of [1, -1]) this.quad(body, [-W * z, eave, D * z], [W * z, eave, D * z], [s * W, eave + h, D * z], [s * W, eave + h, D * z], [0, 0, (2 * W) / CLAP_TILE, 0, s * z > 0 ? (2 * W) / CLAP_TILE : 0, h / CLAP_TILE, s * z > 0 ? (2 * W) / CLAP_TILE : 0, h / CLAP_TILE], wall);
      if (s > 0) this.side(body, W, D, W, -D, eave, eave + h, wall);
      else this.side(body, -W, -D, -W, D, eave, eave + h, wall);
      this.plane([-s * x, low, -s * o], [-s * x, low, s * o], [s * x, top, s * o], [s * x, top, -s * o], roof, trim, 0.2);
      return top;
    }
    // flat: a shallow slope to the rear behind a white cornice
    this.plane([-W - 0.32, eave + 0.32, D + 0.36], [W + 0.32, eave + 0.32, D + 0.36], [W + 0.2, eave + 0.08, -D - 0.2], [-W - 0.2, eave + 0.08, -D - 0.2], roof, trim, 0.32);
    if (spec.roofRail) {
      const [rail, cell] = railOf(spec.roofRail);
      const [y, z, back] = [eave + 0.33, D - 0.05, spec.above ? D - (spec.above.back ?? 1.5) : join ? Math.max(-D, D - 5) : -D + 0.1];
      this.railing([-W + 0.05, y, z], [W - 0.05, y, z], rail, cell, 0.95);
      for (const s of [-1, 1]) if (join?.side !== s) this.railing([s * (W - 0.05), y, z], [s * (W - 0.05), y, back], rail, cell, 0.95);
      if (!join && !spec.above) this.railing([-W + 0.05, y, back], [W - 0.05, y, back], rail, cell, 0.95, false);
    }
    return eave + 0.3;
  }

  /**
   * A side or hipped roof that is more than its plain planes: the front slope is left out where gables stand in it, and the roof of a lower
   * part runs on into the house beside it. `w` and `d` are half its width and depth with the eaves, `e` their height, `m` the pitch.
   */
  private ridge(spec: HouseSpec, W: number, D: number, w: number, d: number, e: number, m: number, eave: number, trim: Rgb, roof: Rgb, raise: number, wallAt: (x: number) => number, join?: Join): void {
    const hip = spec.type === 'hip';
    // How far the ridge ends from the ends of a hipped roof. On a narrow one it runs front to back instead
    const [run, rz] = [hip ? (join ? d : Math.min(w, d)) : 0, hip && !join ? Math.max(0, d - w) : 0];
    const top = e + m * (d - rz);
    // Beside the house it goes on until that roof covers it, or a little way into the wall
    const into = join ? Math.max(0.1, Math.min(12, (this.y0 + top - join.eave) / join.pitch + 0.6)) : 0;
    const cut = (plan: V2[]): V2[] => (join ? clip(plan, (x) => W + into - x * join.side) : plan);
    const [x0, x1] = [join?.side === -1 ? -W - 40 : -w, join?.side === 1 ? W + 40 : w];
    const [r0, r1] = [join?.side === -1 ? x0 : x0 + run, join?.side === 1 ? x1 : x1 - run];
    const eaves = (x: number, z: number): boolean => Math.abs(z) > d - 0.01 || (Math.abs(x) > w - 0.01 && (!join || x * join.side < 0));
    const front: Slope = { y: e + m * d, m, down: [0, 1] };
    /** How far back from its ends the ridge of a side roof with cut-off gables begins. */
    const nip = hip ? 0 : tipOf(spec, 'roof') * d;
    /** The outline of the slope on one side: 1 in front, -1 behind. */
    const flank = (s: 1 | -1): V2[] => {
      const [a, b] = [join?.side === -1 ? 0 : nip, join?.side === 1 ? 0 : nip];
      const plan: V2[] = [[x0, d], [x1, d], ...(b ? [[x1, b], [x1 - b, 0]] as V2[] : [[x1, 0]] as V2[]), ...(a ? [[x0 + a, 0], [x0, a]] as V2[] : [[x0, 0]] as V2[])];
      return s > 0 ? plan : plan.map(([x, z]): V2 => [x, -z]).reverse();
    };
    this.slope(cut(nip ? flank(-1) : [[x1, -d], [x0, -d], [r0, -rz], [r1, -rz]]), { ...front, down: [0, -1] }, roof, trim, eaves);
    if (nip) for (const s of [-1, 1]) if (join?.side !== s) this.slope([[s * w, s * nip], [s * w, -s * nip], [s * (w - nip), 0]], { y: front.y - m * nip + m * w, m, down: [s, 0] }, roof, trim, (x) => Math.abs(x) > w - 0.01);
    if (hip) for (const s of [-1, 1]) {
      if (join?.side === s) continue;
      const r = s < 0 ? r0 : r1;
      this.slope(cut([[s * w, s * d], [s * w, -s * d], [r, -s * rz], [r, s * rz]]), { y: e + m * w, m, down: [s, 0] }, roof, trim, eaves);
    }
    const gables = (spec.gables ?? []).map(([at, half, color, pitch, ahead, pane]) => {
      const out = ahead ?? 0;
      const [x, h, z] = [at * W, half * W, wallAt(at * W)];
      // One that ends in a slope has its eaves all around, as high and as wide as those of the house, and when it is wide a ridge along the front
      const run = Math.min(h + w - W, d - rz);
      if (pitch === 'hip') return { x, h: run, flat: h + w - W - run, p: m, top: e + m * run, z: D + out, color, sloped: true, pane };
      // Never higher than the roof it runs back into
      const rise = Math.min(h * (pitch ?? Math.max(m, 0.55)), e + m * Math.min(d - rz, hip ? w - Math.abs(x) : d) - eave - 0.12);
      return { x, h, flat: 0, p: rise / h, top: eave + rise + 0.05, z: z < D - 0.5 ? D : z, color, sloped: false, pane };
    }).filter((g) => g.p > 0.1).sort((a, b) => a.x - b.x);
    const gaps = gapsIn(spec, W);
    /** The front slope, or a piece of it, without its edge where a dormer stands on the wall below. */
    const lay = (plan: V2[]): void => {
      let left = [plan];
      for (const [a, b] of gaps) left = left.flatMap((p) => [clip(p, (x) => a - x), clip(clip(clip(p, (x) => x - a), (x) => b - x), (_, z) => D - 0.06 - z), clip(p, (x) => x - b)]).filter((p) => p.length > 2);
      for (const p of left) this.slope(p, front, roof, trim, gaps.length ? (x, z) => (Math.abs(z) > d - 0.01 || Math.abs(x) > w - 0.01 ? eaves(x, z) : z > D - 0.07 && gaps.some((g) => g.some((e) => Math.abs(e - x) < 0.01))) : eaves);
    };
    // Between the middles of two gables, the slope shows where it is higher than their roofs
    for (let i = 0; i <= gables.length; i++) {
      let plan = cut(nip ? flank(1) : [[x0, d], [x1, d], [r1, rz], [r0, rz]]);
      for (const [g, s] of [[gables[i - 1], 1], [gables[i], -1]] as const) {
        if (g) plan = clip(clip(plan, (x) => s * (x - g.x) - g.flat), (x, z) => high(front, x, z) - g.top + g.p * (s * (x - g.x) - g.flat));
      }
      lay(plan);
    }
    for (const g of gables) {
      const zf = Math.max(g.z, D) + d - D;
      if (g.sloped) {
        const [a, b, c] = [g.x - g.flat - g.h, g.x + g.flat + g.h, zf - g.h];
        const [l, r] = [g.x - g.flat, g.x + g.flat];
        const own = (x: number, z: number): boolean => z > zf - 0.01 || x < a + 0.01 || x > b - 0.01;
        this.slope([[a, zf], [b, zf], [r, c], [l, c]], { y: e + m * zf, m, down: [0, 1] }, roof, trim, own);
        this.slope([[a, d], [a, zf], [l, c], [l, d - g.h]], { y: g.top - m * l, m, down: [-1, 0] }, roof, trim, own);
        this.slope([[b, zf], [b, d], [r, d - g.h], [r, c]], { y: g.top + m * r, m, down: [1, 0] }, roof, trim, own);
        if (g.flat) this.slope([[l, c], [r, c], [r, d - g.h], [l, d - g.h]], { y: g.top, m: 0, down: [0, 1] }, roof, trim, () => false);
        continue;
      }
      const back = (y: number): number => Math.min(zf - 0.05, (front.y - y) / m);
      const o = g.h + 0.24;
      const low = g.top - g.p * o;
      const tip = tipOf(spec, 'gables');
      if (tip) this.clipped(g.x, o, low, g.top, zf, back, tip, roof, trim, 0.16);
      else {
        this.plane([g.x - o, low, back(low)], [g.x - o, low, zf], [g.x, g.top, zf], [g.x, g.top, back(g.top)], roof, trim, 0.16);
        this.plane([g.x + o, low, zf], [g.x + o, low, back(low)], [g.x, g.top, back(g.top)], [g.x, g.top, zf], roof, trim, 0.16);
      }
      const [kind, tone] = g.color ? (['siding', g.color] as const) : this.skinAt(spec, g.x, eave - 0.2, raise);
      const [a, b, c]: V3[] = [[g.x - g.h, eave, g.z], [g.x + g.h, eave, g.z], [g.x, g.top - 0.05, g.z]];
      const t = kind === 'brick' ? BRICK_TILE : CLAP_TILE;
      const lid = g.top - 0.05 - (g.top - 0.05 - eave) * tip;
      if (tip && kind === 'stone') this.panel('block', a, b, [g.x + g.h * tip, lid, g.z], [g.x - g.h * tip, lid, g.z], rgb(tone));
      else if (tip) this.slice(kind === 'brick' ? this.brick : kind === 'stucco' ? this.plaster : this.wall, g.z, g.h, eave, g.h * tip, lid, rgb(tone), false, g.x);
      else if (!g.color && upTo(spec)) this.gableOn(spec, this.bodyOf(spec), g.z, [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]], raise, rgb(this.skinAt({ ...spec, panels: undefined }, g.x, eave - 0.2, raise)[1]), trim);
      else if (kind === 'stone') this.panel('block', a, b, c, c, rgb(tone));
      else this.quad(kind === 'brick' ? this.brick : kind === 'stucco' ? this.plaster : this.wall, a, b, c, c, [-g.h / t, eave / t, g.h / t, eave / t, 0, g.top / t, 0, g.top / t], rgb(tone));
      const rise = g.top - eave;
      const letter = g.pane ?? spec.attic ?? (rise > 1.6 ? 's' : '');
      const pane = WINDOWS[letter];
      if (pane && isRound(letter)) this.paneAt(letter, g.x, eave + rise * (letter === 'h' ? 0.18 : 0.12), g.z, rise * 0.55, trim);
      else if (pane) {
        const h = Math.min(pane[2], rise * (tip ? Math.min(0.55, 0.72 - tip) : 0.55));
        this.hung('f', g.x, eave + rise * 0.2, pane[1], h, pane[0], trim, 0.05, g.z);
        const shut = this.leafOn(spec, 'attic');
        if (shut) this.leaves(g.x, eave + rise * 0.2, pane[1], h, g.z, (g.h * (rise * 0.8 - h)) / rise, shut);
      }
    }
  }

  /**
   * One slope of a gable roof whose edge is left out where dormers stand on the wall below: `gaps` from the back to the front, half the length and width of the roof, height of the
   * ridge and pitch.
   */
  private notched(s: -1 | 1, gaps: V2[], W: number, far: number, w: number, top: number, m: number, roof: Rgb, trim: Rgb): void {
    const slope: Slope = { y: top, m, down: [s, 0] };
    const piece = (a: number, b: number, out: number, edge: (x: number, z: number) => boolean): void => {
      if (b - a > 0.02) this.slope(s > 0 ? [[0, b], [out, b], [out, a], [0, a]] : [[-out, b], [0, b], [0, a], [-out, a]], slope, roof, trim, edge);
    };
    let from = -far;
    const ends = gaps.flat();
    const edge = (x: number, z: number): boolean => Math.abs(x) > w - 0.01 || Math.abs(z) > far - 0.01 || ends.some((e) => Math.abs(e - z) < 0.01);
    for (const [a, b] of gaps) {
      piece(from, a, w, edge);
      piece(Math.max(from, a), b, W - 0.06, () => false);
      from = Math.max(from, b);
    }
    piece(from, far, w, edge);
  }

  private shedDormer(spec: HouseSpec, s: number, W: number, D: number, eave: number, pitch: number, body: Buf, wall: Rgb, trim: Rgb, roof: Rgb): void {
    if (spec.dormerColor) [body, wall] = [this.wall, rgb(spec.dormerColor)];
    const L = Math.min(D * 0.55, 3);
    const xo = s * W * 0.82;
    const y0 = eave + W * 0.18 * pitch - 0.05;
    const y1 = Math.min(eave + W * pitch - 0.15, y0 + 1.6);
    const z0 = -L * 0.2 - L;
    const z1 = -L * 0.2 + L;
    if (s > 0) this.side(body, xo, z1, xo, z0, y0, y1, wall);
    else this.side(body, xo, z0, xo, z1, y0, y1, wall);
    for (const z of [z0, z1]) this.quad(body, [xo, y0, z], [0, y1, z], [0, y1 + 0.2, z], [xo, y1, z], [0, 0, 1, 1, 1, 1, 0, 1], wall);
    const e: V3 = [xo + s * 0.2, y1, z0 - 0.15];
    const g: V3 = [xo + s * 0.2, y1, z1 + 0.15];
    const t = y1 + 0.35;
    if (s > 0) this.plane(g, e, [0, t, z0 - 0.15], [0, t, z1 + 0.15], roof, trim, 0.12);
    else this.plane(e, g, [0, t, z1 + 0.15], [0, t, z0 - 0.15], roof, trim, 0.12);
  }

  /**
   * The wall along the sidewalk, the yard that it holds up, and the steps through it. `walks` begin with that to the front door, `over` tells how far it goes on
   * beside the house at each end, `taken` where steps and landings of the house are, and `walk` paves a piece of a walk, on the ground or on the raised yard.
   */
  private yardWallOn(spec: HouseSpec, { brow, fill, sod, back }: Bank, W: number, D: number, lip: number, walks: Walk[], ways: Bay[], taken: V2, over: V2, line: number, G: (x: number, z: number) => number, [tone, cell]: [Rgb, Cell], walk: (x: number, z0: number, z1: number, over?: (x: number, z: number) => number) => void, paved: boolean): void {
    const [stuff, tall, , pillars] = spec.yardWall!;
    const [kind, paint] = stuff.split(' ');
    const color = rgb(kind.startsWith('#') ? kind : paint ?? ({ brick: '#96543f', block: '#b8ab97', stone: '#8f8779' }[kind] ?? '#a9a69f'));
    const [T, cap, light] = [0.28, kind === 'concrete' || kind.startsWith('#') ? 0 : 0.07, rgb('#c9c5bb')];
    const zAt = (x: number): number => browAt(brow, x);
    const over0 = (x: number, z: number): number => Math.max(sod(x, z), G(x, z));
    let [x0, x1] = [Math.max(brow[0][0], -W - over[0]), Math.min(brow[brow.length - 1][0], W + over[1])];
    /** An upright piece of it, from left to right as seen from outside, with the heights of its lower and upper corners. */
    const course = ([ax, az]: V2, [bx, bz]: V2, [a0, b0]: V2, [a1, b1]: V2): void => {
      if (Math.max(a1 - a0, b1 - b0) < 0.02) return;
      const L = Math.hypot(bx - ax, bz - az);
      const n = kind === 'stone' || kind === 'block' ? Math.max(1, Math.round(L / 1.5)) : 1;
      const at = (t: number, up: boolean): V3 => [ax + (bx - ax) * t, up ? a1 + (b1 - a1) * t : a0 + (b0 - a0) * t, az + (bz - az) * t];
      for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [at(i / n, false), at((i + 1) / n, false), at((i + 1) / n, true), at(i / n, true)];
        if (kind === 'brick') this.quad(this.brick, a, b, c, d, [0, a[1], L, b[1], L, c[1], 0, d[1]], color);
        else if (n > 1 || kind === 'stone' || kind === 'block') {
          // As much of the picture as it is high, so that the stones keep their shape
          const [u0, v0, u1, , , v1] = this.cell('block');
          const [p, q] = [d[1] - a[1], c[1] - b[1]].map((h) => v0 + (v1 - v0) * Math.min(1, h / 1.5));
          this.quad(this.detail, a, b, c, d, [u0, v0, u1, v0, u1, q, u0, p], color);
        } else if (cap || kind === 'concrete') this.panel('footing', a, b, c, d, color);
        else this.quad(this.plaster, a, b, c, d, [0, a[1], L, b[1], L, c[1], 0, d[1]], color);
      }
    };
    /** The raised yard from one place to another, as far as the house and out to the wall or to `out`. */
    const fillUp = (a: number, b: number, out?: number): void => {
      const [far, near] = [back((a + b) / 2) - 0.05, (x: number): number => out ?? zAt(x) - 0.1];
      const n = Math.max(1, Math.round((near((a + b) / 2) - far) / 3));
      const at = (x: number, t: number): V3 => {
        const z = far + (near(x) - far) * t;
        return [x, sod(x, z), z];
      };
      for (let i = 0; i < n; i++) {
        const q = [at(a, (i + 1) / n), at(b, (i + 1) / n), at(b, i / n), at(a, i / n)] as const;
        if (near(a) > far && q.some(([x, y, z]) => y > G(x, z) + 0.01)) this.panel(cell, ...q, tone);
      }
    };
    /** The side of the raised yard at an opening or at its end: `s` is where that is seen from. */
    const cheek = (x: number, from: number, s: number): void => {
      const n = Math.max(1, Math.round((zAt(x) - from) / 3));
      const at = (t: number): [V2, number, number] => {
        const z = from + (zAt(x) - from) * t;
        return [[x, z], G(x, z) - 0.12, Math.max(G(x, z) - 0.12, t === 1 ? G(x, z) + tall : sod(x, z) + 0.02)];
      };
      if (zAt(x) - from > 0.05) for (let i = 0; i < n; i++) {
        const [p, q] = s < 0 ? [at(i / n), at((i + 1) / n)] : [at((i + 1) / n), at(i / n)];
        course(p[0], q[0], [p[1], q[1]], [p[2], q[2]]);
      }
    };

    // ---- openings: from where to where, and how far back they go: to the house where nothing is given
    const gaps: { a: number; b: number; z?: number }[] = [];
    for (const [i, [x, z, low]] of walks.entries()) {
      if (Math.abs(x) > W - 0.05) {
        // One beside the house ends the raised yard
        walk(x, z, line);
        if (x < 0) x0 = Math.max(x0, x + 0.75);
        else x1 = Math.min(x1, x - 0.75);
        continue;
      }
      const half = i ? 0.75 : Math.max(z > zAt(x) - 0.7 ? 0.9 : 0.72, Math.min(1.5, (spec.stepWidth ?? 0) / 2 + 0.05));
      // Behind the wall at both ends, where the street runs at an angle
      const zw = Math.min(zAt(x - half), zAt(x + half));
      const [foot, up] = [G(x, zw), fill && !low ? sod(x, zw) - G(x, zw) : 0];
      if (up < 0.12 || x < x0 || x > x1) {
        walk(x, z, line);
        gaps.push({ a: x - half, b: x + half });
        continue;
      }
      const n = Math.max(1, Math.round(up / 0.19));
      const run = Math.max(0.14, Math.min(0.28, (zw - z - 0.04) / n));
      const z0 = zw - n * run;
      for (let k = 0; k < n; k++) {
        const [y, y1, za, zb] = [foot + (up * (n - k)) / n, foot + (up * (n - k - 1)) / n, z0 + k * run, z0 + (k + 1) * run];
        this.panel('concrete', [x - half, y, zb], [x + half, y, zb], [x + half, y, za], [x - half, y, za], rgb('#b7b3aa'));
        this.panel('concrete', [x - half, y1 - 0.02, zb], [x + half, y1 - 0.02, zb], [x + half, y, zb], [x - half, y, zb], rgb('#97938a'));
      }
      if (!paved) walk(x, z, z0, over0);
      walk(x, zw + 0.03, line);
      gaps.push({ a: x - half, b: x + half, z: z0 });
    }
    for (const [a, b, z] of ways) gaps.push({ a: a - 0.1, b: b + 0.1, z: z > D + 0.5 ? z - 1 : undefined });
    const spans = fenced(spec);
    if (spans) {
      let from = -99;
      for (const [a, b] of [...spans, [99, 99] as V2]) {
        if (a * W > from) gaps.push({ a: from, b: a * W });
        from = Math.max(from, b * W);
      }
    }

    /** How far out the house and its porch and steps reach at a spot. */
    const limit = (x: number): number => {
      const [t, at] = [x / W, (e?: readonly [number, number, ...unknown[]]): boolean => !!e && x / W > e[0] - 0.05 && x / W < e[1] + 0.05];
      return Math.max(
        lip > D + 0.05 && (!spec.decks || at(spec.decks)) ? lip : D, at(spec.fore) ? D + spec.fore![2] : 0,
        ...(spec.gables ?? []).map(([m, h, , , out]) => (out && Math.abs(t - m) < h + 0.05 ? D + out : 0)), ...(spec.parts ?? []).map((p) => (at(p.span) ? D - (p.back ?? 0) : 0)),
        ...[spec.bay, spec.bay2].map((e) => (e && !e[2] && Math.abs(t - e[0]) * W < bayHalf(W) + 0.15 ? D + 0.62 * bayHalf(W) + 0.15 : 0)), spec.tower && !spec.tower[4] && Math.abs(t - spec.tower[0]) * W < spec.tower[2] / 2 + 0.15 ? D + spec.tower[2] * 0.36 : 0,
        taken[1] - taken[0] > 2.3 && x > taken[0] && x < taken[1] ? walks[0]?.[1] ?? 0 : 0);
    };
    const top = spec.fence ?? 'none';
    const high = { iron: 0.85, picket: 0.8, vinyl: 1.1, chain: 0.95, board: 1.25, rail: 0.8, hedge: 0.6, none: 0, brick: 0, stone: 0 }[top];
    const bar = rgb(spec.fenceColor ?? ({ chain: '#8f9496', iron: '#2a2c2f', board: '#94795a', rail: '#85786a', hedge: '#3f6b2f' } as Record<string, string>)[top] ?? WHITE);
    const bars = ({ chain: 'chain', iron: 'iron', vinyl: 'vinyl', board: 'porchFloor' } as Record<string, Cell>)[top] ?? 'picket';
    const pillar = (x: number): void => {
      const z = Math.min(zAt(x - 0.2), zAt(x + 0.2));
      const y = G(x, z);
      this.box(x - 0.2, y - 0.12, z - 0.4, x + 0.2, y + tall + 0.24, z, color, 'b', kind === 'brick' ? 'brick' : kind === 'concrete' || !cap ? 'concrete' : 'block');
      this.box(x - 0.25, y + tall + 0.24, z - 0.45, x + 0.25, y + tall + 0.32, z + 0.04, light, 'b');
    };
    /** The wall from a to b, and how far back the openings on both sides of it go. */
    const piece = (a: number, b: number, za?: number, zb?: number): void => {
      const xs = [a, ...brow.map((p) => p[0]).filter((x) => x > a + 0.4 && x < b - 0.4), b];
      let [first, last]: (number | null)[] = [null, null];
      for (let i = 1; i < xs.length; i++) {
        const [p, q] = [xs[i - 1], xs[i]];
        if (fill) fillUp(p, q);
        const [zp, zq] = [zAt(p), zAt(q)];
        if (Math.min(zp, zq) - T < limit((p + q) / 2)) continue;
        const [yp, yq] = [G(p, zp), G(q, zq)];
        first ??= p;
        last = q;
        course([p, zp], [q, zq], [yp - 0.12, yq - 0.12], [yp + tall, yq + tall]);
        if (!fill) course([q, zq - T], [p, zp - T], [yq - 0.12, yp - 0.12], [yq + tall, yp + tall]);
        const [hp, hq, o] = [yp + tall + cap, yq + tall + cap, cap ? 0.05 : 0];
        if (cap) this.panel('solid', [p, hp - cap, zp + o], [q, hq - cap, zq + o], [q, hq, zq + o], [p, hp, zp + o], light);
        this.panel(cap ? 'solid' : 'concrete', [p, hp, zp + o], [q, hq, zq + o], [q, hq, zq - T - o], [p, hp, zp - T - o], cap ? light : color);
        if (!high) continue;
        const [mp, mq] = [zp - T / 2, zq - T / 2];
        if (top === 'hedge') this.box(p, Math.min(hp, hq) - 0.3, Math.min(zp, zq) - T - 0.5, q, Math.max(hp, hq) + high, Math.min(zp, zq) - T + 0.05, bar, 'b', 'hedge');
        else {
          if (top === 'rail') for (const y of [0.3, 0.7]) this.panel('solid', [p, hp + y - 0.06, mp], [q, hq + y - 0.06, mq], [q, hq + y + 0.06, mq], [p, hp + y + 0.06, mp], bar);
          else this.panel(bars, [p, hp, mp], [q, hq, mq], [q, hq + high, mq], [p, hp + high, mp], bar);
          // None where a pillar stands
          for (const [x, y, z] of i === 1 ? [[p, hp, mp], [q, hq, mq]] : [[q, hq, mq]]) if (!pillars || (x > a && x < b)) this.box(x - 0.04, y - 0.02, z - 0.04, x + 0.04, y + high + 0.05, z + 0.04, bar, 'b');
        }
      }
      if (fill) {
        cheek(a, za ?? back(a + 0.05) - 0.05, -1);
        cheek(b, zb ?? back(b - 0.05) - 0.05, 1);
        // Behind what goes on beside the house
        for (const [p, q] of [[Math.max(a, W), b], [a, Math.min(b, -W)]]) if (q - p > 0.05) {
          const z = back((p + q) / 2) - 0.05;
          course([q, z], [p, z], [G(q, z) - 0.12, G(p, z) - 0.12], [sod(q, z), sod(p, z)]);
        }
      } else for (const [x, s] of [[first, -1], [last, 1]] as const) if (x !== null) {
        const [z, y] = [zAt(x), G(x, zAt(x))];
        course([x, s < 0 ? z - T : z], [x, s < 0 ? z : z - T], [y - 0.12, y - 0.12], [y + tall, y + tall]);
      }
      if (pillars && first !== null && last !== null && last - first > 0.9) for (const x of [first + 0.2, last - 0.2]) pillar(x);
    };
    let [from, edge]: [number, number | undefined] = [x0, undefined];
    for (const g of [...gaps.sort((p, q) => p.a - q.a), { a: x1, b: x1 } as { a: number; b: number; z?: number }]) {
      const to = Math.min(g.a, x1);
      if (to - from > (fill ? 0.05 : 0.3)) piece(from, to, edge, g.z);
      const [a, b] = [Math.max(from, g.a), Math.min(g.b, x1)];
      if (fill && g.z !== undefined && b - a > 0.05) fillUp(a, b, g.z + 0.02);
      if (g.b > from) [from, edge] = [g.b, g.z];
    }
  }

  /**
   * A clipped shrub with `n` sides (a multiple of 4, or one side gets no width of the picture): how wide it is at some heights, then its tip. Its corners are shared and lit as if it were round, darker toward the ground.
   */
  private clump(x: number, y: number, z: number, n: number, rings: V2[], tip: number, color: Rgb, seed: number): void {
    const buf = this.detail;
    if (buf.off) return;
    const [u0, v0, u1, , , v1] = this.cell('hedge');
    const first = buf.positions.length / 3;
    const add = (p: V3, m: V3, u: number, v: number): void => {
      const [q, o] = [this.at(p), this.at([0, 0, 0])];
      const e = this.at(m).map((c, i) => c - o[i]);
      const l = Math.hypot(...e) || 1;
      const k = 0.55 + 0.45 * Math.min(1, (p[1] - y + 0.05) / Math.min(0.7, tip * 0.8));
      buf.positions.push(...q);
      buf.normals.push(e[0] / l, e[1] / l, e[2] / l);
      buf.uvs.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
      buf.colors.push(color[0] * k, color[1] * k, color[2] * k);
      buf.fourth?.push(this.clean ? 1 : Math.max(0, Math.min(0.996, (q[1] - getTerrainHeight(q[0], q[2])) / WEAR_TALL)));
    };
    // Up and down over the picture, about as fast as around it, so that its leaves are not drawn out on a tall one
    let v = 0;
    const climb = (k: number): number => {
      const [r, h] = rings[k] ?? [0, tip];
      const by = k ? Math.min(1, Math.hypot(h - rings[k - 1][1], r - rings[k - 1][0]) / 0.85) : 0;
      v = v + by <= 1 ? v + by : v - by >= 0 ? v - by : v < 0.5 ? 1 : 0;
      return v;
    };
    rings.forEach(([r, h], k) => {
      const at = climb(k);
      const [low, next] = [rings[k - 1] ?? [r, h - 0.1], rings[k + 1] ?? [0, tip]];
      const up = (low[0] - next[0]) / Math.max(0.05, next[1] - low[1]);
      for (let i = 0; i <= n; i++) {
        const turn = (i / n) * Math.PI * 2 + seed * 6;
        const own = r * (0.94 + 0.12 * ((Math.sin((i % n) * 12.9 + k * 78.2 + seed * 437.6) * 43758.5) % 1) ** 2);
        const [s, c] = [Math.sin(turn), Math.cos(turn)];
        // To and fro over the picture, so that no seam shows
        add([x + s * own, y + h, z + c * own], [s, up, c], Math.abs(((i * 4) / n) % 2 - 1), at);
      }
    });
    add([x, y + tip, z], [0, 1, 0], 0.5, climb(rings.length));
    const w = n + 1;
    const last = first + rings.length * w;
    for (let k = 0; k < rings.length; k++) for (let i = 0; i < n; i++) {
      const a = first + k * w + i;
      if (k + 1 < rings.length) buf.indices.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
      else buf.indices.push(a, a + 1, last);
    }
  }

  /**
   * Shrubs in front of the house. `edges` tells how far out that is, `shut` what they stay clear of on the way in, `free` where the lot is behind the sidewalk,
   * and `top` how high its ground.
   */
  private shrubsOn(list: Exclude<HouseSpec['shrubs'], 'none' | undefined>, W: number, D: number, edges: Bay[], shut: V2[], free: (x: number, z: number) => boolean, top: (x: number, z: number) => number, world: (x: number, z: number) => V2): void {
    const before = (a: number, b: number): number => Math.max(D - 0.4, ...edges.filter((e) => e[0] < b && e[1] > a).map((e) => e[2]));
    const GREENS = ['#577639', '#5f7f41', '#678746'];
    for (const [kind, from, to, tall, count, color] of list) {
      const h = tall ?? { round: 1, tall: 2, hedge: 0.85, bush: 0.9 }[kind];
      const r0 = kind === 'round' ? Math.min(1.3, h * 0.6) : kind === 'tall' ? Math.min(h * 0.3, 0.45 + h * 0.07) : kind === 'bush' ? h * 0.62 : 0.28;
      const single = from === to && kind !== 'hedge';
      const [a, b] = single ? [-W - 0.4, W + 0.4] : [from * W, to * W];
      // What is left of that beside doors, steps and driveways
      let left: V2[] = [[a, b]];
      for (const [p, q] of shut) left = left.flatMap(([u, v]): V2[] => (q <= u || p >= v ? [[u, v]] : [[u, p], [q, v]])).filter(([u, v]) => v - u > (kind === 'hedge' ? 0.6 : r0 * 1.1));
      if (single) {
        // One alone moves aside as far as it has to
        const spot = left.map(([u, v]) => (v - u < r0 * 2 ? (u + v) / 2 : Math.max(u + r0, Math.min(v - r0, from * W)))).sort((p, q) => Math.abs(p - from * W) - Math.abs(q - from * W))[0];
        left = spot === undefined || Math.abs(spot - from * W) > 1.5 ? [] : [[spot - r0, spot + r0]];
      }
      for (const [u, v] of left) {
        if (kind === 'hedge') {
          // In pieces where the wall behind it is further out or back
          const cuts = [...new Set([u, v, ...edges.flatMap((e) => [e[0], e[1]]).filter((x) => x > u + 0.4 && x < v - 0.4)])].sort((p, q) => p - q);
          const runs: Bay[] = [];
          for (let i = 1; i < cuts.length; i++) {
            const [z, last] = [before(cuts[i - 1] + 0.05, cuts[i] - 0.05) + 0.12, runs[runs.length - 1]];
            if (last && Math.abs(last[2] - z) < 0.36) [last[1], last[2]] = [cuts[i], Math.max(last[2], z)];
            else runs.push([cuts[i - 1], cuts[i], z]);
          }
          for (const [p, q, z] of runs) this.hedgeRow(p, q, z, h, rgb(color ?? GREENS[1]), free, top);
          continue;
        }
        const n = count ? Math.max(1, Math.round((count * (v - u)) / (b - a))) : Math.max(1, Math.floor((v - u) / (r0 * 2.5) + 0.2));
        for (let i = 0; i < n; i++) {
          const x = u + ((v - u) * (i + 0.5)) / n;
          let r = Math.min(r0, ((v - u) / n) * 0.62) * (0.93 + 0.14 * spotHash(...world(x, D), 50));
          const at = (): number => before(x - r * 0.75, x + r * 0.75) + r + 0.06;
          while (r > 0.2 && !free(x, at() + r)) r *= 0.84;
          if (r <= 0.2) continue;
          const [z, w] = [at(), world(x, at())];
          const [y, k] = [top(x, z), h * (kind === 'round' ? Math.min(1, (r / r0) * 1.15) : 1) * (0.94 + 0.12 * spotHash(...w, 51))];
          if (kind === 'bush') {
            if (this.planning) houseShrubs.push([...w, k / 1.05, Math.max(0, y - (getTerrainHeight(...w) - this.y0)), ...(color ? [color] : []) as [string?]]);
            continue;
          }
          const tone = rgb(color ?? GREENS[Math.floor(spotHash(...w, 52) * 3)]);
          if (kind === 'round') this.clump(x, y, z, 8, [[r * 0.84, -0.12], [r, k * 0.42], [r * 0.74, k * 0.83]], k, tone, spotHash(...w, 53));
          else this.clump(x, y, z, 8, [[r * 0.8, -0.12], [r, k * 0.22], [r * 0.62, k * 0.66]], k, tone, spotHash(...w, 53));
        }
      }
    }
  }

  /** A clipped hedge from left to right, its back at `z`, with a slanted edge on top in front. */
  private hedgeRow(x0: number, x1: number, z: number, h: number, color: Rgb, free: (x: number, z: number) => boolean, top: (x: number, z: number) => number): void {
    let deep = Math.min(0.75, 0.32 + h * 0.3);
    while (deep > 0.24 && ![x0, (x0 + x1) / 2, x1].every((x) => free(x, z + deep))) deep -= 0.1;
    if (deep <= 0.24) return;
    const n = Math.max(1, Math.round((x1 - x0) / 1.5));
    const spots = Array.from({ length: n + 1 }, (_, i): V2 => [x0 + ((x1 - x0) * i) / n, top(x0 + ((x1 - x0) * i) / n, z + deep / 2)]);
    const [front, dark] = [z + deep, color.map((v) => v * 0.82) as Rgb];
    for (let i = 0; i < n; i++) {
      const [[a, ya], [b, yb]] = [spots[i], spots[i + 1]];
      this.panel('hedge', [a, ya - 0.12, front], [b, yb - 0.12, front], [b, yb + h - 0.12, front], [a, ya + h - 0.12, front], dark, i % 2 === 1);
      this.panel('hedge', [a, ya + h - 0.12, front], [b, yb + h - 0.12, front], [b, yb + h, front - 0.14], [a, ya + h, front - 0.14], color, i % 2 === 1);
      this.panel('hedge', [a, ya + h, front - 0.14], [b, yb + h, front - 0.14], [b, yb + h, z], [a, ya + h, z], color, i % 2 === 1);
    }
    for (const [x, y, s] of [[...spots[0], -1], [...spots[n], 1]]) {
      const [p, q] = s < 0 ? [z, front] : [front, z];
      this.panel('hedge', [x, y - 0.12, p], [x, y - 0.12, q], [x, y + h - 0.04, q], [x, y + h - 0.04, p], dark);
    }
  }

  /**
   * A tall vinyl fence beside the house, on the side `s`, with posts and a rail on top, and a piece at its front end that closes the yard. None where it would be in the
   * way of the neighbor, of a driveway between the two houses or of a street.
   */
  private sideFenceOn(spec: HouseSpec, s: number, W: number, D: number, G: (x: number, z: number) => number, blocked: (x: number, z: number, r: number) => boolean, street: (x: number, z: number) => number, ways: Bay[]): void {
    const [, h = 1.75, color] = spec.sideFence ?? [];
    const [x, front, back] = [s * (W + 1.1), D - 0.45, -D * 0.85];
    const n = Math.max(2, Math.round((front - back) / 2.2));
    const at = (i: number): number => front + ((back - front) * i) / n;
    if (ways.some(([a, b]) => x > a - 0.3 && x < b + 0.3)) return;
    for (let i = 0; i <= n; i++) if (blocked(x, at(i), 0.15) || street(x, at(i)) < 2.4) return;
    // How far away the house next door is. One between 3 and 4 meters from this one may have its driveway there
    for (const z of [front, (front + back) / 2, back]) {
      const next = [0.4, 0.8, 1.2, 1.6, 2, 2.5, 3].find((d) => blocked(x + s * d, z, 0.2)) ?? 9;
      if (next < 0.7 || (!spec.sideFence && next > 1.7 && next < 9)) return;
    }
    if (this.detail.off) return;
    const c = rgb(NAMED[color ?? ''] ?? color ?? WHITE);
    const post = (px: number, z: number): void => {
      const y = G(px, z);
      this.box(px - 0.065, y - 0.15, z - 0.065, px + 0.065, y + h + 0.06, z + 0.065, c, s > 0 ? 'tbl' : 'tbr');
      this.box(px - 0.09, y + h + 0.06, z - 0.09, px + 0.09, y + h + 0.11, z + 0.09, c, s > 0 ? 'bkl' : 'bkr');
    };
    const panel = (ax: number, az: number, bx: number, bz: number): void => {
      const [p, q] = [G(ax, az), G(bx, bz)];
      this.panel('vinyl', [ax, p - 0.05, az], [bx, q - 0.05, bz], [bx, q + h, bz], [ax, p + h, az], c);
      // The rail: its top, and its edge toward the outside
      const [ox, oz] = ax === bx ? [0.045 * s, 0] : [0, 0.045];
      this.panel('solid', [ax - ox, p + h + 0.02, az - oz], [bx - ox, q + h + 0.02, bz - oz], [bx + ox, q + h + 0.02, bz + oz], [ax + ox, p + h + 0.02, az + oz], c);
      this.panel('solid', [ax + ox, p + h - 0.07, az + oz], [bx + ox, q + h - 0.07, bz + oz], [bx + ox, q + h + 0.02, bz + oz], [ax + ox, p + h + 0.02, az + oz], c);
    };
    for (let i = 0; i < n; i++) panel(x, at(i), x, at(i + 1));
    for (let i = 0; i <= n; i++) post(x, at(i));
    if (s > 0) panel(W, front, x, front);
    else panel(x, front, -W, front);
  }

  private yard(spec: HouseSpec, f: Frame, site: HouseSite, room: number, openZ: number, doorX: number, R: () => number, ground: (x: number, z: number) => number, lip: number, taken: [number, number], bays: Bay[], walks: Walk[], bank: Bank | null, below: boolean, edges: Bay[]): { drive: number; back: number; paved: boolean } {
    const { halfW: W, halfD: D } = f;
    const G = (x: number, z: number): number => ground(x, z) - this.y0;
    const plain = G;
    const world = (x: number, z: number): [number, number] => [f.cx + f.rx * x + f.nx * z, f.cz + f.rz * x + f.nz * z];
    /** Ends some paving at the curb, where a street runs at an angle to the house or around its corner. */
    const toCurb = (x: number, z0: number, z1: number): number => {
      const past = (z: number): number => -site.street(...world(x, z));
      let z = z1;
      // Steps as long as the distance to the pavement cannot jump over any of it
      for (let t = z0 + 0.4; t < z; ) {
        const over = past(t);
        if (over > 0.3) z = t;
        else t += Math.max(0.35, 0.3 - over);
      }
      for (let over = past(z); over > 0.3 && z > z0 + 0.4; over = past(z)) z = Math.max(z0 + 0.3, z - Math.max(0.2, over));
      return z;
    };
    const slabOn = (x0: number, z0: number, x1: number, z1: number, color: Rgb, cell: Cell, lift: number, G = plain): void => {
      if (this.planning) recordPaved([world(x0 - 0.3, z0 - 0.3), world(x1 + 0.3, z0 - 0.3), world(x1 + 0.3, z1 + 0.3), world(x0 - 0.3, z1 + 0.3)]);
      let n = Math.max(1, Math.round((z1 - z0) / 2.5));
      let [l0, l1] = [z1 - z0, z1 - z0];
      if (spec.edge) {
        // Never slanted more than a corner cut off at 45 degrees
        const [e0, e1] = [toCurb(x0, z0, z1) - z0, toCurb(x1, z0, z1) - z0];
        [l0, l1] = [Math.min(e0, e1 + x1 - x0), Math.min(e1, e0 + x1 - x0)];
      }
      // Smaller pieces where the ground bends under it, so no corner hangs over the slope
      let m = 1;
      for (let i = 0; i < n; i++) {
        const [b, c, d] = [z0 + (l0 * (i + 1)) / n, z0 + (l1 * i) / n, z0 + (l1 * (i + 1)) / n];
        const x = (x0 + x1) / 2;
        if (Math.abs((G(x0, b) + G(x1, c)) / 2 - G(x, (b + c) / 2)) > 0.04 || Math.abs((G(x0, b) + G(x1, d)) / 2 - G(x, (b + d) / 2)) > 0.04) m = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 1.3));
      }
      if (m > 1) n *= 2;
      for (let k = 0; k < m; k++) {
        const [xa, xb] = [x0 + ((x1 - x0) * k) / m, x0 + ((x1 - x0) * (k + 1)) / m];
        const [la, lb] = [l0 + ((l1 - l0) * k) / m, l0 + ((l1 - l0) * (k + 1)) / m];
        for (let i = 0; i < n; i++) {
          const [a, b, c, d] = [z0 + (la * i) / n, z0 + (la * (i + 1)) / n, z0 + (lb * i) / n, z0 + (lb * (i + 1)) / n];
          this.panel(cell, [xa, G(xa, b) + lift, b], [xb, G(xb, d) + lift, d], [xb, G(xb, c) + lift, c], [xa, G(xa, a) + lift, a], color);
        }
      }
    };
    const clear = (x: number, z: number, r: number): boolean => !site.blocked(...world(x, z), r);

    /** How many meters behind the front a driveway on this side of the house has to end. */
    const reachOf = (s: number): number => Math.min(99, ...(spec.sideRooms ?? []).filter((e) => (e[0] === 'left' ? -1 : 1) === s && !(e[8] === 'posts' && spec.raise > 2.1)).map((e) => e[1] - (e[5] === 'side' || e[5] === 'none' || (e[7] ?? 0) < 0 ? 0.3 : 0.9 + spec.raise * 1.4)));
    // Driveway down whichever side has the space
    let drive = 0;
    /** How far back the driveway goes, and where the back of a car parked in it is. */
    let [back, rear] = [D, D];
    let parked = false;
    // A side entry is mostly where the driveway is
    const entrySide = spec.sideRooms?.length === 1 ? (spec.sideRooms[0][0] === 'left' ? -1 : 1) : 0;
    const first = R() < 0.5 ? 1 : -1;
    for (const s of [entrySide || first, -(entrySide || first)]) {
      if (bays.length) break;
      // Up to a room beside the house, or under one on posts
      if (reachOf(s) < 2.8) continue;
      if ([spec.sideDoor?.[0], spec.ramp?.[0], spec.sidePorch?.[0], spec.sideFence?.[0], ...(spec.sideBays ?? []).filter((e) => !e[4]).map((e) => e[0])].includes(s < 0 ? 'left' : 'right')) continue;
      const x = s * (W + 1.55);
      // On a corner lot one side of the house can be a street
      if (clear(x, D * 0.2, 1.25) && clear(x, D + 0.5, 1.25) && room > 0.4 && !(spec.edge && site.street(...world(x + s * 1.4, D * 0.2)) <= 0)) {
        drive = s;
        break;
      }
    }
    const asphalt = rgb('#4b4d50');
    const line = Math.max(D + room + 0.35, bank ? browAt(bank.brow, doorX) + 0.4 : 0);
    // Cut short by a side street, it would lead nowhere
    if (drive && spec.edge && [W + 0.15, W + 2.95].some((x) => line - toCurb(drive * x, D * 0.05, line) > (W + 2.95) * 0.6)) drive = 0;
    // Most driveways are asphalt of some age, the rest concrete, pavers or gravel
    const pick = Math.abs(Math.sin(f.cx * 12.9898 + f.cz * 78.233) * 43758.5453) % 1;
    const [tar, cell]: [string, Cell] =
      pick < 0.3 ? ['#4b4d50', 'asphalt'] : pick < 0.52 ? ['#6d6f71', 'asphalt'] : pick < 0.66 ? ['#38393b', 'asphalt']
        : pick < 0.86 ? ['#b3afa6', 'concrete'] : pick < 0.94 ? ['#a58a78', 'brick'] : ['#a39a8a', 'concrete'];
    /** Parks a car with its middle at a spot, on some driveways. */
    const park = (x: number, z: number): void => {
      const [wx, wz] = world(x, z);
      const out = R() < 0.3 ? 1 : -1; // most people pull in nose first
      // Left empty where the street cuts across the end of the driveway
      const fits = !spec.edge || [-0.95, 0.95].every((e) => site.street(...world(x + e, z + 2.25)) > 0.05);
      parked = fits;
      if (this.planning && fits) drivewayCars.push([wx, wz, Math.atan2(f.nx * out, -f.nz * out)]);
    };
    if (drive && R() < 0.8) {
      const [x0, x1] = drive > 0 ? [W + 0.15, W + 2.95] : [-W - 2.95, -W - 0.15];
      back = clear(drive * (W + 1.55), -D * 0.6, 1.25) && !(spec.edge && site.street(...world(drive * (W + 2.95), -D * 0.8)) <= 0) ? -D * 0.8 : D * 0.05;
      back = Math.max(back, D - reachOf(drive));
      slabOn(x0, back, x1, line + 0.35, rgb(tar), cell, 0.05);
      if (this.planning) addDriveway(...world((x0 + x1) / 2, line), 1.4);
      const carX = drive * (W + 1.55);
      const at = Math.min(D + 0.3, line - 2.7);
      rear = at - 2.4;
      if (R() < 0.45 && at - back > 2.2 && clear(carX, at, 1.05) && clear(carX, at - 1.7, 1.0)) park(carX, at);
    } else drive = 0;

    const paved = spec.yard ? spec.yard === 'paved' : R() < 0.42;
    // Driveways to garages on the ground and into carports. One leads to doors side by side
    const ways: Bay[] = [];
    for (const [a, b, z] of [...bays].sort((p, q) => p[0] - q[0])) {
      const last = ways[ways.length - 1];
      if (last && a - last[1] < 2.5) [last[1], last[2]] = [Math.max(last[1], b), Math.min(last[2], z)];
      else ways.push([a, b, z]);
    }
    for (const [a, b, z] of ways) {
      const end = paved && !bank?.fill && !(spec.sideGarage && (a > W - 0.01 || b < 0.01 - W)) ? D + 0.1 : line + 0.35;
      if (end - z < 0.2 || room < 0.5) continue;
      slabOn(a, z, b, end, rgb(tar), cell, 0.05);
      if (this.planning) addDriveway(...world((a + b) / 2, line), Math.min(2.6, (b - a) / 2));
      const [x, at] = [(a + b) / 2, Math.min(Math.max(z, D) + 3.1, line - 2.7)];
      if (R() < 0.45 && at - 2.4 > z && clear(x, at, 1.05) && clear(x, at - 1.7, 1.0)) park(x, at);
    }
    const inWay = (x: number, r: number): boolean => ways.some(([a, b]) => x > a - r && x < b + r) || walks.some(([a]) => Math.abs(x - a) < 0.6 + r);
    if (bank) {
      const walk = (x: number, z0: number, z1: number, over?: (x: number, z: number) => number): void => {
        if (z1 > z0 + 0.2) slabOn(x - 0.6, z0 - 0.05, x + 0.6, z1, rgb('#aaa69f'), 'concrete', 0.045, over);
      };
      const tones: [Rgb, Cell] = paved ? (R() < 0.6 ? [asphalt, 'asphalt'] : [rgb('#a5a29c'), 'concrete']) : [lawnColor(), 'asphalt'];
      if (paved && !bank.fill) slabOn(-W - 0.1, D + 0.02, W + 0.1, line, ...tones, 0.04);
      this.yardWallOn(spec, bank, W, D, lip, room > 0.5 ? [[doorX, openZ, below || undefined], ...walks] : [], ways, taken, [drive < 0 ? 0 : 0.6, drive > 0 ? 0 : 0.6], line, G, tones, walk, paved);
      if (this.planning && bank.fill) recordPaved([[-W, D], [W, D], [W, line - 0.75], [-W, line - 0.75]].map(([x, z]) => world(x, z)));
    } else if (room > 0.5) {
      if (paved) slabOn(-W - 0.1, D + 0.02, W + 0.1, line, R() < 0.6 ? asphalt : rgb('#a5a29c'), R() < 0.6 ? 'asphalt' : 'concrete', 0.04);
      else for (const [x, z] of [[doorX, openZ], ...walks]) if (line > z + 0.4) slabOn(x - 0.6, z - 0.05, x + 0.6, line, rgb('#aaa69f'), 'concrete', 0.045);
    }

    if (!paved && room > 1.2) for (const x of [-W * 0.82, -W * 0.3, W * 0.3, W * 0.82]) {
      if (R() < 0.45 || Math.abs(x - doorX) < 1.3) continue;
      const z = D + 0.55 + R() * 0.2;
      if ((z < openZ + 0.3 && Math.abs(x - doorX) < 2.4) || inWay(x, 0.5)) continue;
      if (spec.decks && (spec.decks[2] < 1 || spec.deckBase) && x > spec.decks[0] * W - 0.4 && x < spec.decks[1] * W + 0.4) continue;
      const [wx, wz] = world(x, z);
      const size = 0.5 + R() * 0.42;
      if (this.planning && !spec.shrubs && !(bank && (z > browAt(bank.brow, x) - 0.6))) houseShrubs.push(bank?.fill ? [wx, wz, size, Math.max(0, bank.sod(x, z) - G(x, z))] : [wx, wz, size]);
    }

    if (Array.isArray(spec.shrubs)) {
      const steps = (spec.stepWidth ?? 1.5) / 2 + 0.12;
      const shut: V2[] = [
        // Before steps that run down along the front they can stand, but not at the foot of those
        [doorX - steps, doorX + steps], ...taken.flatMap((x, i): V2[] => (Math.abs(x - doorX) < 1.2 ? [] : [i ? [x - 0.3, x + 0.9] : [x - 0.9, x + 0.3]])), ...walks.map(([x]): V2 => [x - 0.8, x + 0.8]), ...ways.map(([a, b]): V2 => [a - 0.15, b + 0.15]),
        ...[spec.garage ?? []].flat().map((at): V2 => [at * W - (spec.garageWidth ?? 2.6) / 2 - 0.15, at * W + (spec.garageWidth ?? 2.6) / 2 + 0.15]),
        ...(spec.frontGarage ? [[spec.frontGarage[0] * W - (spec.frontGarage[1] ?? 1) * 1.38 - 0.5, spec.frontGarage[0] * W + (spec.frontGarage[1] ?? 1) * 1.38 + 0.5] as V2] : []),
        ...(spec.ramp && spec.ramp[0] !== 'front' ? [(spec.ramp[0] === 'left' ? [-99, doorX] : [doorX, 99]) as V2] : []),
      ];
      const top = (x: number, z: number): number => Math.max(G(x, z), bank?.fill && z < browAt(bank.brow, x) ? bank.sod(x, z) : -99);
      this.shrubsOn(spec.shrubs, W, D, [...edges, [...taken, openZ + (spec.stairs?.startsWith('end') ? 0.62 : 0)]], shut, (x, z) => site.curb(...world(x, z)) > 2.08 && !(bank && z > browAt(bank.brow, x) - 0.42), top, world);
    }

    // Fence along the sidewalk with an opening at the steps
    const fence = spec.fence ?? (['none', 'none', 'chain', 'vinyl', 'iron', 'hedge', 'picket', 'brick', 'chain', 'none'] as FenceType[])[Math.floor(R() * 10)];
    const zf = D + room - 0.05;
    const spans = fenced(spec);
    if (fence !== 'none' && zf > openZ + 0.25 && room > 1.1 && !bank) {
      const run = (x0: number, x1: number, whole = !spans): void => {
        if (!whole) {
          for (const [a, b] of spans!) run(Math.max(x0, a * W), Math.min(x1, b * W), true);
          return;
        }
        if (x1 - x0 < 0.5) return;
        const n = Math.max(1, Math.round((x1 - x0) / 1.9));
        for (let i = 0; i < n; i++) {
          const [a, b] = [x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n];
          // Deep yards end where the street may already have turned toward the house
          if (ways.length && [a, b].some((x) => site.street(...world(x, zf)) < 0.2)) continue;
          const [ya, yb] = [G(a, zf), G(b, zf)];
          if (fence === 'hedge' || fence === 'brick' || fence === 'stone') {
            const h = fence === 'hedge' ? 0.95 : 0.55;
            const deep = fence === 'hedge' ? 0.55 : 0.28;
            const top = Math.max(ya, yb) + h;
            this.box(a, Math.min(ya, yb) - 0.1, zf - deep, b, top, zf, rgb((fence !== 'hedge' && spec.fenceColor) || { hedge: '#3f6b2f', brick: '#96543f', stone: '#8f8779' }[fence]), 'b', fence === 'stone' ? 'block' : fence);
            if (fence !== 'hedge') this.box(a, top, zf - deep - 0.05, b, top + 0.07, zf + 0.05, rgb('#c9c5bb'), 'kblr', 'solid');
            continue;
          }
          if (fence === 'rail') {
            // Two slim rails between posts
            const wood = rgb(spec.fenceColor ?? '#85786a');
            for (const y of [0.42, 0.86]) {
              this.panel('solid', [a, ya + y - 0.07, zf], [b, yb + y - 0.07, zf], [b, yb + y + 0.07, zf], [a, ya + y + 0.07, zf], wood);
              this.panel('solid', [a, ya + y + 0.07, zf], [b, yb + y + 0.07, zf], [b, yb + y + 0.05, zf - 0.09], [a, ya + y + 0.05, zf - 0.09], wood);
            }
            this.box(b - 0.07, yb - 0.1, zf - 0.12, b + 0.07, yb + 1.08, zf + 0.02, wood, 'b');
            continue;
          }
          const h = fence === 'board' ? 1.5 : fence === 'vinyl' ? 1.25 : fence === 'picket' ? 0.95 : 1.1;
          const c = rgb(spec.fenceColor ?? (fence === 'chain' ? '#8f9496' : fence === 'iron' ? '#2a2c2f' : fence === 'board' ? '#94795a' : WHITE));
          const cell: Cell = fence === 'chain' ? 'chain' : fence === 'iron' ? 'iron' : fence === 'vinyl' ? 'vinyl' : fence === 'board' ? 'porchFloor' : 'picket';
          this.panel(cell, [a, ya, zf], [b, yb, zf], [b, yb + h, zf], [a, ya + h, zf], c);
          this.box(b - 0.045, yb - 0.1, zf - 0.045, b + 0.045, yb + h + 0.06, zf + 0.045, c, 'b');
        }
      };
      // Open at the walk and at the driveways
      let from = -W - (drive < 0 ? 0 : 0.6);
      for (const [a, b] of [[doorX - 0.85, doorX + 0.85], ...walks.map(([x]) => [x - 0.85, x + 0.85]), ...ways.map(([a, b]) => [a - 0.1, b + 0.1])].sort((p, q) => p[0] - q[0])) {
        run(from, a);
        from = Math.max(from, b);
      }
      run(from, W + (drive > 0 ? 0 : 0.6));
    }
    // Tall vinyl fence down the side away from the driveway: where a line about a photo asks for one, and by chance at some of the homes without a photo
    const luck = R();
    const away = luck < 0.45 && !spec.bare ? (drive ? -drive : R() < 0.5 ? 1 : -1) : 0;
    const asked = spec.sideFence ? (spec.sideFence[0] === 'left' ? -1 : 1) : 0;
    const s = spec.bare ? 0 : asked || ('at' in spec || luck > SIDE_FENCES ? 0 : away);
    if (s) this.sideFenceOn(spec, s, W, D, G, (x, z, r) => !clear(x, z, r), (x, z) => site.street(...world(x, z)), ways);
    // The city's blue recycling cart, and a brown or black one for trash: at the corner by the driveway, behind the car that is
    // parked there, or against the front
    const old = R() < 0.4;
    const color = R() < 0.5 ? 0x4a2a26 : 0x26282b;
    if ((old || spotHash(f.cx, f.cz, 30) < 0.4) && !spec.bare) {
      const near = doorX > 0 ? -1 : 1;
      const s = drive || (inWay(near * (W - 0.8), 0.5) ? -near : near);
      const from = parked ? rear - 0.45 : D - 0.75;
      const beside = drive !== 0 && from - 1.05 > back && !(parked && spotHash(f.cx, f.cz, 33) < 0.6);
      for (const [i, c] of [0x1d3f8a, color].entries()) {
        const [x, z] = beside ? [s * (W + 0.44), from - i * 0.7] : [s * (W - 0.42 - i * 0.7), lip + 0.44];
        if (!beside && (bank?.fill || inWay(x, 0.3) || (x + 0.35 > taken[0] && x - 0.35 < taken[1]) || room - (lip - D) < 1)) continue;
        const turn = beside ? s * Math.PI / 2 : 0;
        const askew = (spotHash(f.cx, f.cz, 31 + i) - 0.5) * 0.3;
        if (site.curb(...world(x, z)) < 2 || !clear(x, z, 0.2)) continue;
        if (this.planning) houseBarrels.push([...world(x, z), Math.atan2(f.nx, f.nz) + turn + askew, c]);
      }
    }
    return { drive, back, paved };
  }
}

// ---------------------------------------------------------------- houses without a photo

const WALLS: [string, number][] = [
  ['#ecebe7', 26], ['#e2e3e4', 12], ['#efe9d9', 9], ['#d6d8da', 7], ['#b4b8bd', 8], ['#8b9097', 7], ['#666c74', 5],
  ['#cfc5b2', 7], ['#bfae96', 3], ['#c2d2dc', 4], ['#8fa9bd', 3], ['#3a4f6e', 2], ['#c9d6c8', 4], ['#a3a98c', 3],
  ['#ead9a4', 4], ['#7d3a35', 1.5], ['#8a7460', 2],
];
const ROOFS = ['#55575b', '#636569', '#4a4b4f', '#6d6259', '#5d5a57', '#75777b'];
const DOORS = [WHITE, WHITE, WHITE, '#7a2a28', '#1f3350', '#2c4a3a', '#1f2022', '#5b3a2a', '#2f7f96'];
const SHUTTERS = ['#20242a', '#20242a', '#6e2b2e', '#2f4660', '#38513f', '#5f6a75'];

export function pick<T>(list: readonly T[], t: number): T {
  return list[Math.min(list.length - 1, Math.floor(t * list.length))];
}

function pickWall(b: BuildingData, t: number): string {
  if (b.wc !== undefined) {
    // Colors sampled from street photos carry glare and shade, so use the nearest real siding color
    const [r, g, bl] = [(b.wc >> 16) & 255, (b.wc >> 8) & 255, b.wc & 255];
    const sat = (Math.max(r, g, bl) - Math.min(r, g, bl)) / 255;
    if (Math.min(r, g, bl) > 175 && sat < 0.24) return pick(['#ecebe7', '#ecebe7', '#e2e3e4', '#efe9d9'], t);
    let best = WALLS[0][0];
    let d0 = Infinity;
    for (const [hex] of WALLS) {
      const n = parseInt(hex.slice(1), 16);
      const d = (r - ((n >> 16) & 255)) ** 2 + (g - ((n >> 8) & 255)) ** 2 + (bl - (n & 255)) ** 2;
      if (d < d0) [d0, best] = [d, hex];
    }
    return best;
  }
  const total = WALLS.reduce((a, w) => a + w[1], 0);
  let k = t * total;
  for (const [hex, w] of WALLS) if ((k -= w) <= 0) return hex;
  return WALLS[0][0];
}

/** State property records: building style and storeys, keyed by map position. See the note in homeFacts.json. */
const records = (factsFile as { at: Record<string, string> }).at;

export function recordFor(b: BuildingData): string | undefined {
  const { ob } = b.was ?? b;
  return ob && records[`${Math.round(ob[0])},${Math.round(ob[1])}`];
}

/**
 * Shapes a house from its record. The storeys and style are the real ones; the mix of roofs, bays and
 * porches within each style follows street photos of Revere homes.
 */
function fromRecord(spec: HouseSpec, code: string, W: number, D: number, s: number, R: () => number, district: string): HouseSpec {
  const pines = district === 'Point of Pines';
  const style = code[0];
  const n = Math.max(1, Math.min(4, parseInt(code.slice(1), 10) || 1));
  const upper = /[AHT]$/.exec(code)?.[0];
  const width = W * 2;
  const wide = width > 7.4;
  const o = -s;
  const w = (kinds: string): string => pick(kinds.split(''), R());
  const mix = <T>(...options: [T, number][]): T => {
    let k = R() * options.reduce((a, x) => a + x[1], 0);
    for (const [v, odds] of options) if ((k -= odds) <= 0) return v;
    return options[0][0];
  };

  /** Bay on one side, porch or door on the other. */
  const faceOn = (bayOdds: number, porchOdds: number): void => {
    const floors = spec.type === 'gambrel' || spec.type === 'mansard' ? spec.floors - 1 : spec.floors;
    const bayed = wide && R() < bayOdds;
    const bw = bayHalf(W);
    const bx = o * (W - bw - 0.15);
    if (bayed) spec.bay = [bx / W, floors];
    const inner = bayed ? (bx + s * (bw + 0.06)) / W : o;
    const span: [number, number] = [Math.min(inner, s), Math.max(inner, s)];
    const middle = (span[0] + span[1]) / 2;
    spec.door = { ...spec.door!, at: bayed ? middle + s * 0.12 : s * 0.5 };
    let covered = 1;
    if (R() < porchOdds) {
      const levels = floors >= 3 ? mix([3, 48], [2, 17], [1, 35]) : floors === 2 ? mix([2, 40], [1, 60]) : 1;
      spec.decks = [...span, Math.min(levels, floors)];
      spec.deckOpen = levels < floors && R() < 0.55;
      if (R() < 0.22) spec.deckColor = pick(['#7a4b36', '#8b6a4a', '#8d9196'], R());
      else if (R() < 0.12) spec.deckSolid = true;
      if (floors === 2 && levels === 2 && R() < 0.45) Object.assign(spec, { deckRoom: true, deckOpen: false, deckSolid: false });
      covered = levels + (spec.deckOpen ? 1 : 0);
    } else spec.entry = pick(['vestibule', 'stoop', 'stoop'] as const, R());
    const beside = wide ? `${w('1b')}@${(middle - s * 0.28).toFixed(2)}` : '';
    const rows = [bayed ? (span[1] - span[0] > 1.05 ? beside : '') : `${wide ? '3' : '2'}@${o * 0.45}`];
    for (let k = 1; k < spec.floors; k++) {
      if (k < covered) rows.push('');
      else rows.push(bayed ? `${w('1b')}@${middle.toFixed(2)}` : wide ? `${w('12')}@-.5 ${w('12')}@.5` : '1@-.45 b@.45');
    }
    spec.front = rows;
  };
  const steep = { A: 0.78, H: 0.86, T: 0.95 }[upper ?? 'A'] as number;
  const attic = (): Partial<HouseSpec> => ({ type: 'gable', attic: pick(['2', '2', '2', '1'], R()), pitch: Math.min(steep, 4.2 / W), dormer: R() < 0.4 });

  /**
   * Raised ranch, the most common house in the city: a "one-storey" two-family is one floor over a lived-in
   * lower level. About three in five have the door on a half landing; the rest climb to the main floor.
   */
  const raisedRanch = (): void => {
    const long = wide && W >= D * 0.8;
    Object.assign(spec, {
      type: long ? mix(['side', 66], ['hip', 34]) : mix(['gable', 52], ['hip', 48]), floors: 1, pitch: long ? 0.3 : 0.4, attic: 'v', dormer: false,
      raise: 2.1 + R() * 0.2, base: R() < 0.68 ? 'brick' : pick(['wall', 'concrete'], R()), entry: 'stoop', rail: R() < 0.72 ? 'iron' : 'white', yard: 'grass', bay: undefined, decks: undefined,
      skin: R() < 0.17 ? 'brick' : spec.skin,
    });
    if (spec.skin === 'brick') Object.assign(spec, { wall: pick(['#8f4c3c', '#9a5a45', '#7f4336', '#a8876a'], R()), base: pick(['wall', 'concrete'], R()), shutters: undefined });
    if (W > 3 && R() < 0.62) {
      const at = long && R() < 0.62 ? s * R() * 0.16 : s * (1 - 1.2 / W);
      Object.assign(spec, { foyer: R() < 0.68 ? 'brick' : 'wall', door: { ...spec.door!, at } });
      const near = Math.abs(at) < 0.3;
      spec.front = [near ? `${w('3BB')}@${o * 0.58} ${w('22')}@${s * 0.62}` : W > 4.6 ? `${w('3B')}@${o * 0.05 - s * 0.05} 2@${o * 0.7}` : `${w('3BB')}@${o * 0.34}`];
      spec.lower = near ? `2@${o * 0.58} 2@${s * 0.62}` : W > 4.6 ? `2@${o * 0.05} 2@${o * 0.7}` : `${w('23')}@${o * 0.34}`;
      if (near && W > 5.2 && R() < 0.18) Object.assign(spec, { garage: s * 0.66, lower: `2@${o * 0.58}` });
    } else {
      // Long steps up to the main floor, usually with the garage underneath
      Object.assign(spec, { door: { ...spec.door!, at: wide ? -s * 0.06 : s * 0.62 } });
      spec.front = [wide ? `3@${o * 0.58} 2@${s * 0.55}` : `${w('3B')}@${o * 0.34}`];
      if (R() < 0.62) Object.assign(spec, wide ? { garage: s * 0.62, lower: `2@${o * 0.62}` } : { garage: o * 0.36 });
      else spec.lower = wide ? `2@${o * 0.62} 2@${s * 0.6}` : `2@${o * 0.36}`;
    }
  };
  if ((style === 'S' || style === 'W' || style === 'T') && n === 1 && !upper) {
    raisedRanch();
    return spec;
  }
  // West Revere's 1960s and 70s two-families: two floors over the same lower level, under a low hipped roof
  if ((style === 'W' || style === 'T') && n === 2 && !upper && W > 3.2 && district.startsWith('West Revere') && R() < 0.4) {
    Object.assign(spec, {
      type: mix(['hip', 78], ['side', 22]), pitch: 0.28, attic: 'v', dormer: false, raise: 1.5 + R() * 0.35, base: 'brick', foyer: R() < 0.7 ? 'brick' : 'wall', entry: 'stoop', rail: 'iron', yard: 'grass',
      bay: undefined, decks: undefined, door: { ...spec.door!, at: s * (1 - 1.25 / W) }, lower: `${w('23')}@${o * 0.3}`,
    });
    spec.front = [`${w('3B')}@${o * 0.3}`, `${w('3B2')}@${o * 0.3} 1@${s * 0.68}`];
    return spec;
  }

  if (style === 'T' || style === 'A' || style === 'G' || style === 'M' || (style === 'W' && n >= 3)) {
    if (n >= 3) Object.assign(spec, { type: 'flat', floors: n });
    else if (upper) Object.assign(spec, n === 1 ? { ...attic(), floors: 1 } : mix([attic(), 84], [{ type: 'gambrel', floors: 3, attic: '2' }, 9], [{ type: 'hip', dormer: true }, 7]));
    else if (n === 2) Object.assign(spec, { type: mix(['flat', 38], ['hip', 34], ['gable', 28]), dormer: R() < 0.5, attic: '1', pitch: 0.55 });
    else Object.assign(spec, { type: mix(['gable', 60], ['hip', 40]), floors: 1, attic: '1', raise: 1.4 });
    if (style === 'G') {
      // Small brick block: flat front, matching windows, door in the middle
      Object.assign(spec, { skin: 'brick', wall: pick(['#8f4c3c', '#9a5a45', '#7f4336', '#a8876a'], R()), base: 'concrete', shutters: undefined, bay: undefined, door: { at: 0, style: 'half', color: '#26282b' }, entry: 'stoop', rail: 'iron', fence: 'none' });
      spec.front = Array.from({ length: spec.floors }, (_, k) => (wide ? (k ? '2@-.62 1@0 2@.62' : '2@-.62 2@.62') : k ? '1@-.5 1@.5' : `2@${o * 0.45}`));
      return spec;
    }
    faceOn(n >= 3 ? 0.76 : 0.68, n >= 3 ? 0.78 : 0.68);
    return spec;
  }

  if (style === 'R' || style === 'S') {
    const raised = style === 'S' || n > 1;
    Object.assign(spec, {
      type: wide && W >= D * 0.8 ? mix(['side', 66], ['hip', 34]) : mix(['gable', 62], ['hip', 38]), floors: 1, pitch: 0.4,
      raise: raised ? 1.5 + R() * 0.7 : 0.5 + R() * 0.7, base: pick(['brick', 'concrete', 'brick', 'wall'], R()), entry: 'stoop',
      rail: R() < 0.6 ? 'iron' : 'white', door: { ...spec.door!, at: wide ? s * 0.12 : s * 0.55 }, yard: 'grass',
    });
    if (raised && spec.raise > 2 && wide) spec.garage = s * 0.62;
    spec.front = [wide ? `3@${o * 0.52} 2@${s * 0.62}` : `${R() < 0.5 ? '3' : 'B'}@${o * 0.38}`];
    return spec;
  }

  if (style === 'B') {
    Object.assign(spec, {
      type: mix(['hip', 42], ['gable', 40], ['side', 10], ['flat', 8]), floors: 1, pitch: upper ? 0.72 : 0.5, dormer: !!upper || R() < 0.3,
      attic: upper ? '1' : 'v', entry: pick(['stoop', 'porch', 'sunporch', 'stoop'] as const, R()), door: { ...spec.door!, at: s * (wide ? 0.08 : 0.5) },
    });
    spec.front = [wide ? `2@${o * 0.55} 2@${s * 0.6}` : `${w('23B')}@${o * 0.42}`];
    return spec;
  }

  if (style === 'C' || (n === 1 && upper && wide && W > D * 0.9)) {
    // Cape: ridge along the street, or its gable end on narrow lots
    if (wide || W > D) {
      const kind = R();
      Object.assign(spec, { type: 'side', floors: 1, dormers: kind < 0.38 ? 2 : undefined, dormer: kind > 0.84 ? 'full' : kind > 0.6, pitch: Math.min(0.88, 4 / D), entry: pick(['stoop', 'stoop', 'vestibule'] as const, R()), door: { ...spec.door!, at: 0 }, raise: 0.45 + R() * 0.45 });
      spec.front = ['2@-.58 2@.58'];
    } else {
      Object.assign(spec, { floors: 1, attic: '2', pitch: 0.95, dormer: R() < 0.5 });
      spec.front = [`2@${o * 0.42}`];
    }
    return spec;
  }

  // Point of Pines counts the rooms under the roof as a storey, so most two-storey cottages there have one full floor
  if (pines && style === 'O' && n === 2 && !upper && R() < 0.67) {
    const across = R() < 0.6;
    Object.assign(spec, {
      type: across ? 'side' : 'gable', floors: 1, dormer: across && R() < 0.35 ? 'full' : true, attic: '2', raise: 0.9 + R() * 0.6,
      pitch: across ? 0.75 : Math.min(0.95, 4 / W), entry: pick(['stoop', 'stoop', 'sunporch', 'sunporch', 'porch'] as const, R()), door: { ...spec.door!, at: s * 0.35 }, yard: 'grass',
    });
    spec.front = [`3@${o * 0.45}`];
    return spec;
  }
  if (n === 1 && upper) {
    Object.assign(spec, mix(
      [{ type: 'gable', floors: 1, attic: pick(['2', '2', '1'], R()), pitch: Math.min(1.05, 4 / W), dormer: R() < 0.55, raise: 0.7 + R() * 0.7 } as Partial<HouseSpec>, 74],
      [{ type: 'gambrel', floors: 2, attic: 'v' } as Partial<HouseSpec>, 26],
    ));
    Object.assign(spec, { entry: pick(['stoop', 'sunporch', 'vestibule', 'porch'] as const, R()) });
    spec.front = [wide ? `3@${o * 0.42}` : `2@${o * 0.42}`, '1@-.48 1@.48'];
    return spec;
  }
  if (n === 1) {
    Object.assign(spec, {
      type: wide && W > D ? mix(['side', 60], ['hip', 40]) : mix(['gable', 62], ['hip', 28], ['flat', 10]), floors: 1, attic: 'v', pitch: 0.5,
      raise: 0.7 + R() * 0.6,
      entry: pick(['stoop', 'stoop', 'sunporch', 'vestibule'] as const, R()),
    });
    spec.front = [wide ? `3@${o * 0.45}` : `${w('2B')}@${o * 0.42}`];
    return spec;
  }

  // Two full floors
  if (upper) Object.assign(spec, mix([attic(), 80], [{ type: 'gambrel', floors: 3, attic: '2' } as Partial<HouseSpec>, 10], [{ type: 'hip', dormer: true } as Partial<HouseSpec>, 10]));
  else if (style === 'N') Object.assign(spec, { type: wide && W >= D * 0.75 ? mix(['side', 60], ['hip', 20], ['gable', 20]) : mix(['gable', 62], ['hip', 26], ['side', 12]), attic: '1', pitch: 0.56 });
  else if (style === 'W') Object.assign(spec, { type: mix(['hip', 38], ['gable', 40], ['flat', 14], ['gambrel', 8], ['mansard', 3]), attic: pick(['v', '1', '2'], R()), pitch: 0.55 + R() * 0.12, dormer: R() < 0.45 });
  else Object.assign(spec, { type: mix(['gable', 54], ['gambrel', 20], ['flat', 17], ['hip', 9], ['mansard', 4]), attic: pick(['v', '1', '2'], R()), pitch: 0.6 + R() * 0.2, dormer: R() < 0.2 });
  if (spec.type === 'side') {
    Object.assign(spec, { entry: R() < 0.35 ? 'porch' : 'stoop', door: { ...spec.door!, at: wide ? 0 : s * 0.5 }, dormer: false });
    spec.front = wide ? ['2@-.6 2@.6', '1@-.68 1@0 1@.68'] : [`2@${o * 0.4}`, '1@-.45 1@.45'];
    return spec;
  }
  if (spec.type === 'gambrel' && !upper) spec.floors = 2;
  faceOn(style === 'W' ? 0.6 : 0.34, style === 'W' ? 0.58 : 0.42);
  if (spec.type === 'gambrel' && spec.floors === 2) spec.front![1] = '1@-.48 1@.48';
  if (spec.type === 'mansard') spec.front![spec.floors - 1] = '';
  return spec;
}

export function inventSpec(b: BuildingData, W: number, D: number, seed: number): HouseSpec {
  const R = rand(seed);
  const arch = b.a ?? 3;
  const width = W * 2;
  const wall = pickWall(b, R());
  const roll = R();
  const s = R() < 0.5 ? -1 : 1;
  const dark = parseInt(wall.slice(1, 3), 16) < 150;
  const spec: HouseSpec = {
    type: 'gable',
    floors: 2,
    raise: 0.6 + R() * 0.75,
    wall,
    roof: pick(ROOFS, R()),
    base: pick(['concrete', 'concrete', 'block', 'wall', 'concrete'], R()),
    shutters: !dark && R() < 0.42 ? pick(SHUTTERS, R()) : undefined,
    door: { at: s * 0.55, color: pick(DOORS, R()), style: pick(['storm', 'storm', 'panel', 'oval', 'half'] as const, R()) },
    entry: 'stoop',
    rail: pick(['white', 'white', 'white', 'iron', 'iron', 'red', 'gray', 'brown'], R()),
    pitch: 0.62 + R() * 0.28,
  };
  const w = (kinds: string): string => pick(kinds.split(''), R());
  const o = -s;
  const record = recordFor(b);
  if (record) return fromRecord(spec, record, W, D, s, R, getDistrictName(b.ob![0], b.ob![1]));

  if (arch === 2 && width > 6 && roll < 0.62) {
    // Three-decker
    Object.assign(spec, { type: 'flat', floors: 3, bay: width > 7 ? [o * 0.52, 3] : undefined, entry: R() < 0.5 ? 'porch' : 'stoop' });
    spec.front = width > 7 ? [`${w('1b')}@${s * 0.05}`, `${w('1b')}@${s * 0.62} ${w('1b')}@${s * 0.05}`, `${w('1b')}@${s * 0.62} ${w('1b')}@${s * 0.05}`] : [`2@${o * 0.4}`, '1@-.45 b@.45', '1@-.45 b@.45'];
    return spec;
  }
  if (arch === 7 || (width > 10.5 && D < W)) {
    // Split-level or ranch: long side to the street, picture window, brick below
    Object.assign(spec, {
      type: roll < 0.72 ? 'side' : 'hip', floors: arch === 3 ? 2 : 1, raise: 0.9 + R() * 0.7, pitch: 0.38,
      base: pick(['brick', 'concrete', 'brick', 'wall'], R()), rail: R() < 0.6 ? 'iron' : 'white', door: { ...spec.door!, at: s * 0.12 },
      entry: 'stoop', yard: 'grass',
    });
    if (width < 7.6) {
      Object.assign(spec, { type: 'gable', pitch: 0.42, door: { ...spec.door!, at: s * 0.6 }, raise: 1.1 + R() * 0.9 });
      spec.front = [`${roll < 0.5 ? '3' : 'B'}@${o * 0.35}`];
    } else spec.front = [`3@${o * 0.52} 2@${s * 0.62}`, '1@-.72 1@-.25 1@.25 1@.72'];
    return spec;
  }
  const narrow = width < 7.4;
  if (arch === 3 || arch === 2) {
    if (!narrow && roll < 0.42) {
      // Two-family with a hipped roof and an attic dormer
      Object.assign(spec, { type: 'hip', dormer: R() < 0.8, entry: pick(['vestibule', 'porch', 'porch', 'stoop'] as const, R()) });
      spec.bay = R() < 0.62 ? [o * 0.55, 2] : undefined;
      spec.front = spec.bay ? ['', `${w('1b')}@${s * 0.5}`] : [`3@${o * 0.42}`, `2@${o * 0.45} 2@${s * 0.5}`];
      return spec;
    }
    if (roll < 0.8) {
      Object.assign(spec, { attic: pick(['1', '2', '2', 'v'], R()), dormer: R() < 0.3, entry: pick(['porch', 'vestibule', 'stoop', 'sunporch'] as const, R()) });
      spec.bay = !narrow && R() < 0.4 ? [o * 0.55, 2] : undefined;
      spec.front = spec.bay ? ['', `${w('1b')}@${s * 0.45}`] : [narrow ? `2@${o * 0.42}` : `3@${o * 0.42}`, narrow ? '1@-.45 b@.45' : `${w('12')}@-.5 ${w('12')}@.5`];
      return spec;
    }
    if (roll < 0.9) {
      Object.assign(spec, { type: 'gambrel', floors: 3, attic: '2', entry: pick(['porch', 'vestibule'] as const, R()) });
      spec.front = [`2@${o * 0.42}`, narrow ? '1@-.45 1@.45' : '2@-.5 2@.5', ''];
      return spec;
    }
    Object.assign(spec, { type: 'side', entry: R() < 0.5 ? 'porch' : 'stoop', door: { ...spec.door!, at: narrow ? s * 0.5 : 0 } });
    spec.front = narrow ? [`2@${o * 0.4}`, '1@-.45 1@.45'] : ['2@-.6 2@.6', '1@-.68 1@0 1@.68'];
    return spec;
  }

  // Capes, cottages and small singles
  if (narrow) {
    if (roll < 0.4) {
      Object.assign(spec, { attic: R() < 0.6 ? 'v' : '1', pitch: 0.42 + R() * 0.3, entry: R() < 0.3 ? 'sunporch' : 'stoop', stairs: R() < 0.4 ? (s > 0 ? 'left' : 'right') : 'front' });
      spec.front = [`${w('2B')}@${o * 0.42}`, R() < 0.5 ? `2@${o * 0.3}` : '1@-.42 b@.42'];
    } else if (roll < 0.58) {
      Object.assign(spec, { floors: 1, attic: '2', pitch: 0.95, raise: 0.8 + R() * 0.6, entry: R() < 0.45 ? 'sunporch' : 'stoop' });
      spec.front = [`2@${o * 0.42}`];
    } else if (roll < 0.74) {
      Object.assign(spec, { type: 'gambrel', entry: R() < 0.5 ? 'sunporch' : 'stoop', attic: 'v' });
      spec.front = [`2@${o * 0.42}`, '1@-.5 1@.5'];
    } else if (roll < 0.86) {
      // Garage underneath, long stairs up to the main floor
      Object.assign(spec, { raise: 2.25, base: 'wall', garage: o * 0.38, rail: 'white', attic: R() < 0.5 ? '2' : 'v', pitch: 0.5, yard: 'paved' });
      spec.front = [`B@${o * 0.38}`, '1@-.4 1@.4'];
      if (R() < 0.45) Object.assign(spec, { floors: 1, attic: '2', pitch: 0.7 });
    } else {
      Object.assign(spec, { type: 'flat', bay: undefined });
      spec.front = [`B@${o * 0.4}`, '1@-.45 1@.45'];
    }
    return spec;
  }
  if (roll < 0.34) {
    Object.assign(spec, { type: 'side', floors: 1, dormer: true, pitch: 0.78, entry: R() < 0.4 ? 'sunporch' : R() < 0.5 ? 'porch' : 'stoop', door: { ...spec.door!, at: 0 }, raise: 0.6 + R() * 0.5 });
    spec.front = ['2@-.58 2@.58'];
  } else if (roll < 0.58) {
    // Bungalow
    Object.assign(spec, { type: 'hip', floors: 1, dormer: true, pitch: 0.6, entry: pick(['porch', 'stoop', 'stoop'] as const, R()), door: { ...spec.door!, at: s * 0.08 } });
    spec.front = [`2@${o * 0.55} 2@${s * 0.6}`];
  } else if (roll < 0.86) {
    Object.assign(spec, { attic: pick(['1', '2'], R()), pitch: 0.75, floors: R() < 0.55 ? 2 : 1, entry: pick(['vestibule', 'stoop', 'porch', 'sunporch'] as const, R()), dormer: R() < 0.35 });
    spec.front = [`3@${o * 0.42}`, '1@-.45 1@.45'];
  } else {
    Object.assign(spec, { type: 'gambrel', attic: 'v', entry: pick(['vestibule', 'porch'] as const, R()) });
    spec.front = [`3@${o * 0.42}`, '1@-.5 1@.5'];
  }
  return spec;
}

// ---------------------------------------------------------------- the whole city

interface SpecEntry extends HouseSpec {
  at: [number, number];
}

/**
 * Finds what stands within `reach` meters of a place, for lists that every building in the city is held against, several times each.
 * Of two that are that close it is the nearer one.
 */
export function byPlace<T extends { at?: [number, number] }>(list: readonly T[], reach: number): (x: number, z: number) => T | undefined {
  const SIZE = 16;
  const cells = new Map<number, T[]>();
  const cell = (x: number, z: number): number => (Math.floor(x / SIZE) + 2048) * 4096 + Math.floor(z / SIZE) + 2048;
  for (const one of list) {
    // Into every square it can be found from
    for (const id of new Set([-reach, reach].flatMap((dx) => [-reach, reach].map((dz) => cell(one.at![0] + dx, one.at![1] + dz))))) {
      const there = cells.get(id);
      if (there) there.push(one);
      else cells.set(id, [one]);
    }
  }
  return (x, z) => {
    let best: T | undefined;
    let nearest = reach * reach;
    for (const one of cells.get(cell(x, z)) ?? []) {
      const d = (one.at![0] - x) ** 2 + (one.at![1] - z) ** 2;
      if (d < nearest) [nearest, best] = [d, one];
    }
    return best;
  };
}

const photoSpecAt = byPlace((specsFile as unknown as { houses: SpecEntry[] }).houses, 2.5);

/** True for ordinary homes, which this module draws. Named, branded and landmark buildings keep their own models. */
export function isHouse(b: BuildingData): boolean {
  const arch = b.a ?? 3;
  // Small apartment and shop outlines are houses when the property record says so
  const code = arch === 1 || arch === 5 ? recordFor(b) : undefined;
  const listed = code !== undefined && 'OWTABCRSNG'.includes(code[0]) && parseInt(code.slice(1), 10) < 5;
  // A few small homes are listed as sheds on the map, or as shops in the records; a photo settles it
  const seen = b.ob !== undefined && specFor(b) !== undefined;
  const shed = arch === 6 && seen;
  if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7 && !listed && !shed) return false;
  const home = code ?? recordFor(b);
  if (!seen && home && (home[0] === 'M' || home[0] === 'K' || (home[0] === 'G' && parseInt(home.slice(1), 10) >= 4))) return false;
  if (b.br || b.n || b.tn || b.bk || !b.ob) return false;
  const [, , , , hl, hw] = b.ob;
  // A photo settles this too: long ranches, and rows of houses built onto each other
  return hl >= 2.4 && hw >= 1.5 && hl <= (seen ? 21 : 15) && hw <= (seen ? 14 : 11);
}

function specFor(b: BuildingData): SpecEntry | undefined {
  const [x, z] = (b.was ?? b).ob!;
  return photoSpecAt(x, z);
}

const pavedCells = new Map<string, number[][]>();
const PAVED_GRID = 8;

function recordPaved(corners: [number, number][]): void {
  const flat = corners.flat();
  const xs = corners.map((c) => c[0]);
  const zs = corners.map((c) => c[1]);
  for (let gx = Math.floor(Math.min(...xs) / PAVED_GRID); gx <= Math.floor(Math.max(...xs) / PAVED_GRID); gx++)
    for (let gz = Math.floor(Math.min(...zs) / PAVED_GRID); gz <= Math.floor(Math.max(...zs) / PAVED_GRID); gz++) {
      const key = `${gx},${gz}`;
      const list = pavedCells.get(key);
      if (list) list.push(flat);
      else pavedCells.set(key, [flat]);
    }
}

/** True on driveways, walks and paved front yards, where grass must not grow. */
export function isPavedYard(x: number, z: number): boolean {
  for (const q of pavedCells.get(`${Math.floor(x / PAVED_GRID)},${Math.floor(z / PAVED_GRID)}`) ?? []) {
    let sign = 0;
    let inside = true;
    for (let i = 0; i < 4 && inside; i++) {
      const [ax, az, bx, bz] = [q[i * 2], q[i * 2 + 1], q[((i + 1) % 4) * 2], q[((i + 1) % 4) * 2 + 1]];
      const c = (bx - ax) * (z - az) - (bz - az) * (x - ax);
      if (sign === 0) sign = Math.sign(c);
      else if (c * sign < 0) inside = false;
    }
    if (inside) return true;
  }
  return false;
}

/** Corners just under the roof edge (x, y, z) where power and phone lines can reach a building. */
export const wireCorners = new Map<BuildingData, [number, number, number][]>();

/** Cars parked in driveways: x, z and heading. */
export const drivewayCars: [number, number, number][] = [];

/** Trash and recycling carts beside the houses: x, z, which way they face and their color. */
export const houseBarrels: [number, number, number, number][] = [];

/** Shrubs in front of grass-yard houses: x, z, size, how high a wall holds up the yard they stand in, and their color where a photo shows another one than green. Drawn with the city's other bushes. */
export const houseShrubs: [number, number, number, number?, string?][] = [];

const TILE = 240;

/**
 * Packs one tile's shapes, a few thousand corners at a time so driving stays smooth. Colors and
 * normals fit in bytes, which keeps ten thousand houses light.
 */
function* toGeometry(buf: Buf): Generator<void, THREE.BufferGeometry, void> {
  const n = buf.positions.length / 3;
  const positions = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const normals = new Int8Array(n * 4);
  const colors = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      positions[i * 3 + k] = buf.positions[i * 3 + k];
      normals[i * 4 + k] = Math.round(buf.normals[i * 3 + k] * 127);
      colors[i * 4 + k] = Math.min(255, Math.round(buf.colors[i * 3 + k] * 255));
    }
    uvs[i * 2] = buf.uvs[i * 2];
    uvs[i * 2 + 1] = buf.uvs[i * 2 + 1];
    colors[i * 4 + 3] = buf.fourth ? Math.round(buf.fourth[i] * 255) : 255;
    if (i % 4000 === 3999) yield;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(buf.indices, 1) : new THREE.Uint16BufferAttribute(buf.indices, 1));
  yield;
  g.computeBoundingSphere();
  yield;
  releaseGeometryCpuArraysOnUpload(g);
  return g;
}

type BlockPainter = (h: HouseBuilder, b: BuildingData, site: HouseSite, seed: number) => void;

/** Shells are walls, brick and roofs, seen from far off. Details are windows, doors, trim and yards. Small things are what houseWear.ts adds. */
type Part = 'shell' | 'detail' | 'small';
const PARTS: readonly Part[] = ['shell', 'detail', 'small'];
const PART_DIST: Record<Part, number> = { shell: 1050, detail: 520, small: 55 };
const TILE_RADIUS = TILE * 0.72;

/** Tiles are ready this far before they come into view. */
const AHEAD = 160;
/** A bigger move than this between two updates is a jump across town, not driving. */
const JUMP = 120;
/** After a jump, tiles this close are drawn before the next frame. The rest follow within moments. */
const JUMP_NEAR = 420;

interface Tile {
  cx: number;
  cz: number;
  list: BuildingData[];
  /** What the site said while planning, in order. Later passes read it back, so a house comes out the same whenever it is drawn. */
  answers: Float64Array;
  todo: Set<Part>;
  /** What has been drawn, kept on phones so far-off tiles can be forgotten again. */
  meshes: Partial<Record<Part, THREE.Mesh[]>>;
}

interface Job {
  tile: Tile;
  part: Part;
  steps: Generator<void, void, void>;
}

/**
 * Draws houses around the player instead of all ten thousand at once. Planning covers the whole
 * city up front, because parked cars, shrubs, mowed grass and power lines depend on it.
 */
export class HouseStream {
  /** Finishes everything in view on each update, for tests that take pictures. */
  public instant = false;
  private job: Job | null = null;
  private x = Number.NaN;
  private z = Number.NaN;
  /** Where the last search for missing tiles came up empty, and the view distance then. */
  private idle: [number, number, number] | null = null;

  constructor(
    private readonly tiles: Tile[],
    private readonly inBlocks: Set<BuildingData>,
    private readonly drawBlock: BlockPainter | undefined,
    private readonly materials: Record<'wall' | 'brick' | 'roof' | 'detail' | 'stains', THREE.Material>,
    private readonly parent: THREE.Object3D,
    /** For what low graphics leaves out. */
    private readonly extras: THREE.Object3D,
    private readonly chunkMgr: SpatialChunkManager
  ) {}

  /** Call every frame with the point the city is drawn around. */
  public update(x: number, z: number): void {
    const jumped = !(Math.hypot(x - this.x, z - this.z) < JUMP);
    if (jumped) this.forgetFar(x, z);
    [this.x, this.z] = [x, z];
    if (this.instant) this.run(Infinity, Infinity);
    else if (jumped) this.run(Infinity, JUMP_NEAR);
    else if (!this.settled()) this.run(4, Infinity);
    else if (Math.hypot(x - this.lastSweep[0], z - this.lastSweep[1]) > 240 || Number.isNaN(this.lastSweep[0])) this.forgetFar(x, z);
  }

  /** Draws everything in view of a point, pausing so the page stays responsive. */
  public async fill(x: number, z: number, pause: () => Promise<void>): Promise<void> {
    [this.x, this.z] = [x, z];
    while (!this.run(120, Infinity)) await pause();
  }

  private lastSweep = [Number.NaN, Number.NaN];

  /** Phones cannot hold the whole city, so houses well out of view are dropped and drawn again on return. */
  private forgetFar(x: number, z: number): void {
    if (!isPhoneMode()) return;
    this.lastSweep = [x, z];
    const scale = this.chunkMgr.getViewScale();
    for (const tile of this.tiles) {
      if (this.job?.tile === tile) continue;
      const d = Math.hypot(tile.cx - x, tile.cz - z);
      for (const part of PARTS) {
        const meshes = tile.meshes[part];
        if (!meshes || d < PART_DIST[part] * scale + TILE_RADIUS + AHEAD + 240) continue;
        for (const mesh of meshes) {
          this.parent.remove(mesh);
          this.chunkMgr.unregister(mesh);
          mesh.geometry.dispose();
        }
        delete tile.meshes[part];
        tile.todo.add(part);
      }
    }
    this.idle = null;
  }

  private settled(): boolean {
    const i = this.idle;
    return !this.job && i !== null && i[2] === this.chunkMgr.getViewScale() && Math.hypot(this.x - i[0], this.z - i[1]) < 20;
  }

  /** Works for up to `ms` on missing tiles within `reach`, nearest first. True when none are left. */
  private run(ms: number, reach: number): boolean {
    const end = performance.now() + ms;
    for (;;) {
      this.job ??= this.next(reach);
      if (!this.job) return true;
      while (!this.job.steps.next().done) if (performance.now() >= end) return false;
      this.job = null;
      if (performance.now() >= end) return false;
    }
  }

  private next(reach: number): Job | null {
    const scale = this.chunkMgr.getViewScale();
    let best: [Tile, Part] | null = null;
    let nearest = Infinity;
    for (const tile of this.tiles) {
      if (!tile.todo.size) continue;
      const d = Math.hypot(tile.cx - this.x, tile.cz - this.z);
      if (d >= nearest || d > reach + TILE_RADIUS) continue;
      for (const part of PARTS) {
        if (!tile.todo.has(part) || d > PART_DIST[part] * scale + TILE_RADIUS + AHEAD || (part === 'small' && !wearShown())) continue;
        [best, nearest] = [[tile, part], d];
        break;
      }
    }
    if (!best) {
      if (reach === Infinity) this.idle = [this.x, this.z, scale];
      return null;
    }
    const [tile, part] = best;
    return { tile, part, steps: this.draw(tile, part) };
  }

  private *draw(tile: Tile, part: Part): Generator<void, void, void> {
    tile.todo.delete(part);
    // Phones draw plain walls, which need no height
    const measured = (): Buf => (isPhoneMode() ? newBuf() : { ...newBuf(), fourth: [] });
    const bufs = { wall: measured(), brick: measured(), roof: newBuf(), detail: newBuf(), stains: measured() };
    bufs.wall.off = bufs.brick.off = bufs.roof.off = part !== 'shell';
    bufs.detail.off = part !== 'detail';
    const builder = new HouseBuilder(bufs.wall, bufs.brick, bufs.roof, bufs.detail);
    const small = part === 'small';
    if (small) [builder.extras, builder.stains] = ['only', bufs.stains];
    let k = 0;
    const site: HouseSite = { curb: () => tile.answers[k++], blocked: () => tile.answers[k++] === 1, street: () => tile.answers[k++] };
    for (const b of tile.list) {
      drawOne(builder, b, site, this.inBlocks, this.drawBlock);
      yield;
    }
    for (const name of ['wall', 'brick', 'roof', 'detail', 'stains'] as const) {
      const buf = bufs[name];
      if (!buf.indices.length) continue;
      const mesh = new THREE.Mesh(yield* toGeometry(buf), this.materials[name]);
      mesh.castShadow = !small;
      mesh.receiveShadow = true;
      mesh.visible = false; // the chunk manager shows it on its next pass
      (small ? this.extras : this.parent).add(mesh);
      if (isPhoneMode()) (tile.meshes[part] ??= []).push(mesh);
      this.chunkMgr.register(mesh, tile.cx, tile.cz, TILE_RADIUS, PART_DIST[part], small ? 0 : part === 'shell' ? 150 : 60);
      yield;
    }
    if (!tile.todo.size && !isPhoneMode()) {
      tile.list = [];
      tile.answers = new Float64Array(0);
    }
  }
}

/** Roofs seen in the state's 2025 aerial photo, keyed like the property records. See the note in homeRoofs.json. */
const roofs = (roofsFile as { at: Record<string, string> }).at;
const ROOF_TYPES: Record<string, RoofType> = { g: 'gable', s: 'side', h: 'hip', f: 'flat', b: 'gambrel', c: 'side', m: 'mansard' };

/** The roof that the aerial photo shows for a house, if it could be made out. */
export function roofFor(b: BuildingData): { type?: RoofType; dormers: number; long: boolean; solar: boolean; color?: string } | undefined {
  const { ob } = b.was ?? b;
  const seen = ob && roofs[`${Math.round(ob[0])},${Math.round(ob[1])}`];
  if (!seen) return undefined;
  const [kind, color] = seen.split('#');
  return {
    type: ROOF_TYPES[kind[0]],
    dormers: Number(/\d/.exec(kind)?.[0] ?? 0),
    long: kind[0] === 'c' || kind.includes('d'),
    solar: kind.includes('z'),
    color: color && `#${color}`,
  };
}

/** The best guess for a house nobody has a street photo of: inventSpec() under the roof that is really there. */
export function guessSpec(b: BuildingData, W: number, D: number, seed: number): HouseSpec {
  let spec = inventSpec(b, W, D, seed);
  const seen = roofFor(b);
  if (!seen) return spec;
  const inRoof = (t: RoofType): boolean => t === 'gambrel' || t === 'mansard';
  let { type } = seen;
  // From above a gambrel looks like a gable and a mansard like a hipped or flat roof, so some of those guesses stand
  if ((type === 'gable' && spec.type === 'gambrel' && seed % 3 === 0) || ((type === 'hip' || type === 'flat') && spec.type === 'mansard')) type = spec.type;
  if (type) {
    // Another throw of the dice keeps the windows, doors and porches that go with such a roof
    let plain = inRoof(spec.type) ? undefined : spec;
    for (let k = 1; k < 24 && spec.type !== type; k++) {
      spec = inventSpec(b, W, D, seed + k * 7919);
      if (!inRoof(spec.type)) plain ??= spec;
    }
    if (spec.type !== type) {
      spec = { ...(plain ?? spec), type };
      if (inRoof(type)) {
        // The top floor moves into the roof
        spec.floors = Math.max(2, spec.floors);
        const walls = spec.floors - 1;
        if (spec.bay) spec.bay = [spec.bay[0], Math.min(spec.bay[1], walls)];
        if (spec.decks) spec.decks = [spec.decks[0], spec.decks[1], Math.min(spec.decks[2], walls)];
        const rows = [...(spec.front ?? [])];
        rows[walls] = type === 'gambrel' ? '1@-.48 1@.48' : '';
        spec.front = rows;
      } else if (type === 'side') spec.pitch = Math.min(0.75, 4 / D);
      else if (type === 'hip') spec.pitch = Math.min(0.56, spec.pitch ?? 0.5);
      else if (type === 'gable') Object.assign(spec, { attic: spec.attic ?? '1', pitch: Math.min(0.75, 4 / W) });
    }
    const any = seen.dormers > 0 || seen.long;
    spec.dormers = type === 'side' && seen.dormers ? seen.dormers : undefined;
    // A small dormer on a hipped roof hardly shows from above, so there the guess stands
    if (type !== 'hip' || any) spec.dormer = type === 'side' ? seen.long && 'full' : any;
    if (type === 'side' && any) spec.pitch = Math.max(spec.pitch ?? 0, Math.min(0.7, 3.4 / D));
  }
  if (seen.color) spec.roof = seen.color;
  spec.solar = seen.solar || undefined;
  return spec;
}

/** Where a home stands and what it looks like. One trimmed to its street keeps the look its place on the map gives it. */
export function planHome(b: BuildingData): { frame: Frame; spec: HouseSpec; seed: number } | null {
  const matched = specFor(b);
  const frameOf = (q: BuildingData): Frame | null => houseFrame(matched?.face !== undefined ? { ...q, f: matched.face } : q);
  const frame = frameOf(b);
  const from = b.was ? frameOf(b.was) : frame;
  if (!frame || !from) return null;
  const seed = (Math.round(from.cx * 7.3) * 73856093) ^ (Math.round(from.cz * 7.3) * 19349663) ^ ((b.c ?? 0) * 83492791);
  let spec: HouseSpec = matched ?? guessSpec(b, frame.halfW, frame.halfD, seed);
  // The street photos were taken from below, so solar panels come from the aerial photo for these too
  if (matched && spec.solar === undefined && roofFor(b)?.solar) spec = { ...spec, solar: true };
  // The trimmed box already has the real size of the house in it
  if (b.was && (spec.size || spec.shift)) spec = { ...spec, size: undefined, shift: undefined };
  // null in the file means the house goes without
  if (b.room) spec = { ...spec, ...(Object.fromEntries(Object.entries(b.room).map(([k, v]) => [k, v ?? undefined])) as Partial<HouseSpec>) };
  return { frame, spec, seed };
}

export function drawOne(builder: HouseBuilder, b: BuildingData, site: HouseSite, inBlocks: Set<BuildingData>, drawBlock?: BlockPainter): void {
  if (drawBlock && inBlocks.has(b)) {
    const { ob } = b.was ?? b;
    drawBlock(builder, b, site, (Math.round(ob![0] * 7.3) * 73856093) ^ (Math.round(ob![1] * 7.3) * 19349663));
    return;
  }
  const home = planHome(b);
  if (!home) return;
  builder.build(home.frame, home.spec, site, home.seed ^ 0x5bd1e995);
  if (builder.planning) wireCorners.set(b, builder.corners);
}

/**
 * Plans every house in the city. The stream then draws them near the player, and the material is
 * the one whose windows light up at night.
 */
export async function buildRevereHouses(
  houses: BuildingData[],
  parent: THREE.Object3D,
  chunkMgr: SpatialChunkManager,
  shingles: { map: THREE.Texture; normalMap: THREE.Texture },
  site: HouseSite,
  blocks: { list: BuildingData[]; draw: BlockPainter } | undefined,
  pause: () => Promise<void>
): Promise<{ material: THREE.MeshStandardMaterial; stream: HouseStream }> {
  const clap = clapboard();
  const wallMat = weather(new THREE.MeshStandardMaterial({
    vertexColors: true, map: clap.map, normalMap: clap.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.86, envMapIntensity: 0.8,
    color: new THREE.Color(1.24, 1.15, 1.02), // offsets the blue skylight, which made white siding look gray
  }), 'siding');
  const bricks = brickwork();
  const brickMat = weather(new THREE.MeshStandardMaterial({ vertexColors: true, map: bricks.map, normalMap: bricks.normal, roughness: 0.92, envMapIntensity: 0.6 }), 'brick');
  const roofMat = weather(new THREE.MeshStandardMaterial({
    vertexColors: true, map: shingles.map, normalMap: shingles.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.92, envMapIntensity: 0.55,
  }), 'roof');
  const atlas = drawAtlas();
  const tex = (c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const detailMat = weather(new THREE.MeshStandardMaterial({
    vertexColors: true, map: tex(atlas.color, true), roughnessMap: tex(atlas.rough, false), emissiveMap: tex(atlas.glow, true),
    emissive: new THREE.Color(0xffc978), emissiveIntensity: 0.05, roughness: 1, alphaTest: 0.5, side: THREE.DoubleSide, envMapIntensity: 1.0,
  }), 'trim');
  // Most houses are drawn later, and maybe none of a kind is there yet when letSnowLie() looks
  for (const m of [wallMat, brickMat, roofMat, detailMat]) snowHold(m, 1);

  const tiles = new Map<string, BuildingData[]>();
  const inBlocks = new Set(blocks?.list);
  for (const b of [...houses, ...inBlocks]) {
    const key = `${Math.floor(b.ob![0] / TILE)},${Math.floor(b.ob![1] / TILE)}`;
    const list = tiles.get(key);
    if (list) list.push(b);
    else tiles.set(key, [b]);
  }
  const off = (): Buf => ({ ...newBuf(), off: true });
  const planner = new HouseBuilder(off(), off(), off(), off());
  planner.planning = true;
  const planned: Tile[] = [];
  let since = performance.now();
  for (const [key, list] of tiles) {
    const heard: number[] = [];
    const listen: HouseSite = {
      curb: (x, z) => {
        const d = site.curb(x, z);
        heard.push(d);
        return d;
      },
      blocked: (x, z, radius) => {
        const hit = site.blocked(x, z, radius);
        heard.push(hit ? 1 : 0);
        return hit;
      },
      street: (x, z) => {
        const d = site.street(x, z);
        heard.push(d);
        return d;
      },
    };
    for (const b of list) drawOne(planner, b, listen, inBlocks, blocks?.draw);
    const [tx, tz] = key.split(',').map(Number);
    planned.push({ cx: (tx + 0.5) * TILE, cz: (tz + 0.5) * TILE, list, answers: Float64Array.from(heard), todo: new Set(isPhoneMode() ? PARTS.slice(0, 2) : PARTS), meshes: {} });
    if (performance.now() - since > 120) {
      await pause();
      since = performance.now();
    }
  }
  const stream = new HouseStream(planned, inBlocks, blocks?.draw, { wall: wallMat, brick: brickMat, roof: roofMat, detail: detailMat, stains: stainMaterial() }, parent, wearGroup(parent), chunkMgr);
  return { material: detailMat, stream };
}
