import { emoteRelay } from './emotes';
import { matchReferee } from './matches';
import { raceDirector } from './race';
import type { RoomPartMaker } from './referee';
import { skyKeeper } from './sky';

/** Everything the room itself takes part in. */
export const ROOM_PARTS: readonly RoomPartMaker[] = [matchReferee, skyKeeper, emoteRelay, raceDirector];
