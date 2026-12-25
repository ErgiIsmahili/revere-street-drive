import type { RoomPartMaker } from './referee';

/** The referee for games between players: challenges, bets, scores and who plays next. */
export const matchReferee: RoomPartMaker = () => ({ part: 'match', hear: () => {} });
