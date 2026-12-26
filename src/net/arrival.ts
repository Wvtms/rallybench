/** A stranger has accepted the race. Wait for the room, then for the other game to say "hi". */
import type { Race, RaceView } from '../game/race.ts';
import type { Link } from './link.ts';

/** Milliseconds. A slow machine can spend a long time compiling shaders without reporting progress. */
const EMPTY = 40_000, STALLED = 75_000;
type Lobby = Pick<Race, 'random' | 'state'> & { view: Pick<RaceView, 'there'> };
type Room = Pick<Link, 'state' | 'far'> & Partial<Pick<Link, 'seated'>>;

export class OpponentArrival {
  private room: Room | null = null;
  private loading = false;
  private far = 0;
  private since = 0;

  /** Also called on visibility changes, as a hidden tab can miss every frame. */
  reset() { this.room = null; }

  expired(race: Lobby, room: Room, now = performance.now()): boolean {
    const alone = race.view.there === 'nobody' && (room.state === 'alone' || (room.state === 'opening' && room.seated));
    const loading = race.view.there === 'loading' && room.state === 'linked';
    if (!race.random || race.state !== 'lobby' || !(alone || loading)) { this.reset(); return false; }

    // Progress may arrive out of order when the connection changes. Only a new high buys more time.
    if (room !== this.room || loading !== this.loading || (loading && room.far > this.far)) {
      this.room = room; this.loading = loading; this.far = room.far; this.since = now;
    }
    return now - this.since >= (loading ? STALLED : EMPTY);
  }
}
