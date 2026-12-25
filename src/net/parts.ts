import { matchReferee } from './matches';
import type { RoomPartMaker } from './referee';

/** Everything the room itself takes part in. */
export const ROOM_PARTS: readonly RoomPartMaker[] = [matchReferee];
