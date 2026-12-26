/** Waiting for a matched opponent, with a clock in milliseconds.   node test/arrival.test.ts */
import { OpponentArrival } from '../src/net/arrival.ts';

const wait = new OpponentArrival();
type Args = Parameters<OpponentArrival['expired']>;
const race: Args[0] = { random: true, state: 'lobby', view: { there: 'nobody' } };
let room: Args[1] = { state: 'alone', far: 0 };
function check(what: string, now: number, expired = false) {
  if (wait.expired(race, room, now) !== expired) throw new Error(what);
  console.log('ok   ', what);
}

check('initial frame', 0);
check('still waiting in an empty room', 39_999);
check('empty for forty seconds, even after only three frames', 40_000, true);

room.state = 'linked'; race.view.there = 'loading';
check('the other browser arrives with zero progress', 40_001);
check('time in the empty room does not count against loading', 115_000);
check('no progress for seventy-five seconds', 115_001, true);

room = { state: 'linked', far: 0 };
check('a new room has its own deadline', 120_000);
for (let i = 1; i <= 5; i++) {
  room.far = i / 5;
  check(`a slow download reaches ${i * 20} percent`, 120_000 + i * 60_000);
}
room.far = .9; check('a late progress packet', 475_000);
room.far = 1; check('repeated progress', 485_000);
check('even at 100 percent the game still has to say hi', 495_000, true);

race.view.there = 'here';
check('a game that said hi can wait for Ready', 600_000);
race.view.there = 'loading';
check('a new opponent in the same room gets the full time', 700_000);
wait.reset(); // visibilitychange while the tab has no frames
check('the first frame after a hidden tab returns', 900_000);
check('loading can still time out after the tab returns', 975_000, true);

race.random = false;
check('a friend can take as long as needed', 1_100_000);
check('still waiting for the friend', 1_300_000);
race.random = true; race.state = 'race';
check('the race is underway', 1_400_000);
check('never leave a running race', 1_600_000);
race.state = 'lobby'; room.state = 'off'; race.view.there = 'nobody';
check('a lost connection is handled by Link', 1_700_000);
check('offline time is excluded', 1_800_000);
room.state = 'alone';
check('start waiting once the room is open', 1_900_000);

race.random = true; race.state = 'lobby'; race.view.there = 'nobody';
room = { state: 'opening', far: 0, seated: false };
check('no seat yet', 900_000);
check('no timeout until seated', 950_000);
room = { ...room, seated: true };
check('the server confirms a seat before the other client speaks', 960_000);
check('a silent seat cannot wait forever', 1_000_000, true);
