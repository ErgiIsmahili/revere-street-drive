import type { PersonId } from '../game/people';

/**
 * Who takes a Midnight Ride, where to, and what they say on the way. The people are made up. Lines stay under
 * 60 characters, dry and friendly, and never make fun of a real person or business. `npm run verify:rides`
 * checks them, and that a car can stop at every place.
 */

export type PlaceKind = 'station' | 'beach' | 'food' | 'shop' | 'work' | 'sport' | 'corner' | 'home';

export interface RidePlace {
  name: string;
  /** Its door, or its middle, in the city's meters. */
  at: readonly [x: number, z: number];
  /** The street it faces, where that is not the closest one. */
  street?: string;
  kind: PlaceKind;
}

export const RIDE_PLACES: readonly RidePlace[] = [
  { name: 'Wonderland', at: [294, 670], street: 'North Shore Road', kind: 'station' },
  { name: 'Wonderland, beach side', at: [400, 696], street: 'Ocean Avenue', kind: 'station' },
  { name: 'Revere Beach station', at: [193, 1345], street: 'Shirley Avenue', kind: 'station' },
  { name: 'Beachmont station', at: [220, 2475], street: 'Winthrop Avenue', kind: 'station' },
  { name: 'Suffolk Downs station', at: [-61, 3054], street: 'Bennington Street', kind: 'station' },

  { name: 'The bandstand', at: [336, 1362], street: 'Revere Beach Boulevard', kind: 'beach' },
  { name: 'The beach clock', at: [459, 692], street: 'Revere Beach Boulevard', kind: 'beach' },
  { name: 'The south pavilion', at: [382, 1659], street: 'Revere Beach Boulevard', kind: 'beach' },
  { name: 'The Oak Island pavilion', at: [690, 172], street: 'Revere Beach Boulevard', kind: 'beach' },
  { name: 'Short Beach', at: [1000, 2623], street: 'Winthrop Parkway', kind: 'beach' },
  { name: 'Point of Pines beach', at: [2825, -2412], street: 'Rice Avenue', kind: 'beach' },
  { name: 'The yacht club', at: [2455, -2480], street: 'Rice Avenue', kind: 'beach' },

  { name: "Kelly's", at: [926, -445], street: 'Revere Beach Boulevard', kind: 'food' },
  { name: "Bianchi's", at: [861, -326], street: 'Revere Beach Boulevard', kind: 'food' },
  { name: 'Dryft', at: [378, 609], street: 'Ocean Avenue', kind: 'food' },
  { name: "Nick's Place", at: [298, 1528], street: 'Revere Beach Boulevard', kind: 'food' },
  { name: 'Twist & Shake', at: [301, 1401], street: 'Revere Beach Boulevard', kind: 'food' },
  { name: 'Thmor Da', at: [-22, 1279], street: 'Shirley Avenue', kind: 'food' },
  { name: 'Esquite', at: [137, 1315], street: 'Shirley Avenue', kind: 'food' },
  { name: 'Las Delicias', at: [-181, 1244], street: 'Shirley Avenue', kind: 'food' },
  { name: "Luberto's", at: [-1592, 1411], street: 'Broadway', kind: 'food' },
  { name: "Murray's", at: [-1714, 1572], street: 'Broadway', kind: 'food' },
  { name: 'Volare', at: [-1417, 1035], street: 'Broadway', kind: 'food' },
  { name: 'Brewin Cafe', at: [-1445, 1193], street: 'Broadway', kind: 'food' },
  { name: 'Revere House of Pizza', at: [-1476, 1136], street: 'Broadway', kind: 'food' },
  { name: "Manne's Bakery", at: [-885, -26], kind: 'food' },
  { name: 'The Airport Diner', at: [-730, 1974], kind: 'food' },
  { name: 'Newbridge Cafe', at: [-2989, 809], kind: 'food' },
  { name: 'IHOP', at: [-1041, -394], street: 'Squire Road', kind: 'food' },

  { name: 'Northgate', at: [-1441, -819], street: 'Squire Road', kind: 'shop' },
  { name: 'Target', at: [-447, 2158], street: 'Furlong Drive', kind: 'shop' },
  { name: '7-Eleven on Revere St', at: [374, 119], street: 'Revere Street', kind: 'shop' },
  { name: 'The fish market', at: [-592, -40], kind: 'shop' },
  { name: 'New Deal Fruit', at: [-872, -56], kind: 'shop' },
  { name: 'Orange Grove Market', at: [22, 1290], kind: 'shop' },
  { name: 'Walgreens on Broadway', at: [-1400, 948], street: 'Broadway', kind: 'shop' },

  { name: 'City Hall', at: [-1477, 1297], street: 'Broadway', kind: 'work' },
  { name: 'The library', at: [-1143, 1283], street: 'Beach Street', kind: 'work' },
  { name: 'The post office', at: [-1517, 1210], street: 'Broadway', kind: 'work' },
  { name: 'The Broadway firehouse', at: [-1408, 1010], street: 'Broadway', kind: 'work' },
  { name: 'Revere High', at: [-1036, 913], street: 'East Mountain Avenue', kind: 'work' },
  { name: 'The Registry', at: [-466, 960], street: 'Everett Street', kind: 'work' },
  { name: 'The Four Points hotel', at: [-1645, -1096], street: 'Squire Road', kind: 'work' },

  { name: 'Hill Park', at: [-1674, 807], street: 'Fernwood Avenue', kind: 'sport' },
  { name: 'Della Russo Stadium', at: [-1689, 958], street: 'Park Avenue', kind: 'sport' },
  { name: 'Cronin Rink', at: [-1686, 1815], street: 'Revere Beach Parkway', kind: 'sport' },
  { name: 'Fredericks Park', at: [342, 2694], street: 'Everard Street', kind: 'sport' },
  { name: 'Harmon Park', at: [842, -537], street: 'Oak Island Street', kind: 'sport' },
  { name: 'Gibson Park', at: [2216, -2336], street: 'North Shore Road', kind: 'sport' },
  { name: 'Suffolk Downs', at: [-476, 2566], street: 'Tomasello Way', kind: 'sport' },

  { name: 'Broadway & Revere St', at: [-1034, 294], street: 'Broadway', kind: 'corner' },
  { name: 'Broadway & Park Ave', at: [-1404, 1050], street: 'Broadway', kind: 'corner' },
  { name: 'Broadway & Beach St', at: [-1571, 1455], street: 'Beach Street', kind: 'corner' },
  { name: 'Beachmont Square', at: [249, 2434], street: 'Winthrop Avenue', kind: 'corner' },
  { name: 'Crescent Ave', at: [1070, 2907], street: 'Crescent Avenue', kind: 'corner' },
  { name: 'Washington Ave', at: [-2251, -865], street: 'Malden Street', kind: 'corner' },
  { name: "St. Anthony's", at: [-477, 161], street: 'Revere Street', kind: 'corner' },
  { name: 'The Elks', at: [157, 1309], street: 'Shirley Avenue', kind: 'corner' },
];

/** What passengers have something to say about when the car goes past, by the names in `ON_THE_WAY`. */
export const PASSING: readonly { name: string; at: readonly [x: number, z: number] }[] = [
  { name: 'Wonderland', at: [205, 650] },
  { name: "Kelly's", at: [919, -410] },
  { name: 'Suffolk Downs', at: [-476, 2566] },
  { name: 'Bell Circle', at: [-544, 1124] },
  { name: 'Northgate', at: [-1485, -820] },
  { name: 'City Hall', at: [-1509, 1276] },
  { name: 'Shirley Ave', at: [-26, 1304] },
  { name: 'Della Russo Stadium', at: [-1689, 958] },
  { name: 'The bandstand', at: [319, 1362] },
  { name: 'Point of Pines', at: [2285, -2429] },
];

/** Everybody who may turn up at the curb, and what they are called. */
export const RIDERS: readonly { person: PersonId; names: readonly string[] }[] = [
  { person: 'ped_f1', names: ['Denise', 'Nadine', 'Esther'] },
  { person: 'ped_m3', names: ['Tony', 'Kevin', 'Declan'] },
  { person: 'ped_f5', names: ['Maureen', 'Joanne', 'Sheila'] },
  { person: 'ped_m5', names: ['Danny', 'Minh', 'Vuthy'] },
  { person: 'ped_f4', names: ['Marisol', 'Yesenia', 'Priya'] },
  { person: 'ped_m1', names: ['Walter', 'Emmanuel', 'Reggie'] },
  { person: 'ped_f2', names: ['Sokha', 'Linh', 'Grace'] },
  { person: 'ped_m7', names: ['Luis', 'Youssef', 'Sal'] },
  { person: 'ped_f3', names: ['Chantha', 'Mei', 'Jenny'] },
  { person: 'ped_m2', names: ['Marcus', 'Andre', 'Samuel'] },
  { person: 'ped_f8', names: ['Rosa', 'Carmela', 'Lucia'] },
  { person: 'ped_m6', names: ['Frankie', 'Rafael', 'Omar'] },
  { person: 'ped_f7', names: ['Thida', 'Hana', 'Kim'] },
  { person: 'ped_m4', names: ['Eddie', 'Brendan', 'Kyle'] },
  { person: 'ped_f6', names: ['Angela', 'Samira', 'Theresa'] },
  { person: 'ped_m8', names: ['Dom', 'Nick', 'Paulo'] },
];

/**
 * Lines by what they are about. "from station" fits people picked up at a station, "from Kelly's" only those
 * picked up at Kelly's, and so on.
 */
export type Lines = Readonly<Record<string, readonly string[]>>;

/** Said on getting in. */
export const HELLO: Lines = {
  any: [
    "Hi. I'm the one who was waving.",
    "You're early. Nobody is early in this town.",
    'My last ride said five minutes. An hour ago.',
    "Sorry about the bag. It's mostly snacks.",
    "Any way you like, as long as it's the short way.",
    'My cousin used to do this. He says hi.',
    "You from here? You drive like you're from here.",
    "I'm in no rush. I say that, but I am.",
    "Seat belt's on. Whenever you're ready.",
    "There's a lawn chair holding my parking space.",
    'I found a spot last week. I am never moving that car.',
    'Windows up, windows down, your call.',
    'You passed me twice. I was waving the whole time.',
    'I put on real shoes for this.',
    'If my sister calls, we are almost there.',
  ],
  'from station': [
    'The train got me this far. The rest is you.',
    'I fell asleep at Maverick and woke up here.',
    "The train was on time. I still don't trust it.",
    'I missed my stop by one. Story of my life.',
    'They said shuttle bus. I said no thank you.',
  ],
  'from Wonderland': ['End of the line, they said. Not for me.', 'Everybody off at Wonderland. Every single time.'],
  'from beach': [
    "There's sand in my shoes. Now it's your sand.",
    'I was only going to stay ten minutes.',
    "The water's cold. It's always cold. I went in.",
    "Tide's out, so I'm out.",
    'A seagull got my lunch. We made eye contact.',
  ],
  'from food': [
    "The lid's on tight. Drive like it isn't.",
    'I only went in for one slice.',
    "I saved you a fry. Okay, I didn't.",
    "They gave me extra napkins. That's a warning.",
  ],
  "from Kelly's": ["If it smells like roast beef, that's me.", 'The gulls followed me to the curb. Go, go.'],
  'from shop': [
    'I went in for milk. This is not milk.',
    'The eggs are in the top bag. Just so you know.',
    'I had a list. I followed none of it.',
    'Leaving that parking lot took longer than shopping.',
  ],
  'from work': ["I'm off the clock. Nobody ask me anything.", 'Out on time, for once. Go before they notice.'],
  'from The Registry': ["They called 212 for an hour. I'm 213.", 'In my photo I look like I know something.'],
  'from City Hall': ['One form. Three windows. Two hours.'],
  'from The library': ['Hello. Sorry, I can stop whispering now.'],
  'from Revere High': ['I teach there. Did you ever hand in that essay?', 'Forty essays in this bag. Drive slowly.'],
  'from sport': [
    "We lost. Let's not talk about it. It was the ref.",
    "My knee did that thing again. I'm fine.",
    'I had next. Then it got dark.',
    'I called game on a shot that went in and out.',
  ],
  'from home': [
    'My neighbor is watching. Act expensive.',
    'Did I lock the door? I locked the door. Go.',
    'My mother is at the window. Wave, or she worries.',
    "One second. I forgot something. No, it's here.",
    'You found it. Nobody ever finds this street.',
  ],
  'to station': ['The 4:12, if there is a 4:12.', 'If I miss this train there is always the next one. Maybe.'],
  'to beach': ['I can smell low tide from here.', 'I just want to look at the water for a minute.'],
  'to food': [
    "I've been thinking about this since nine this morning.",
    "I'm buying for six. Nobody's paying me back.",
    'Dinner is at six. In my family that means five.',
  ],
  "to Kelly's": ['Roast beef, sauce, no talking until I am done.'],
  'to shop': ['I need one thing. I will come out with nine.', 'We are out of everything. Even the list.'],
  'to work': ["I'm late. They expect it by now.", "I told them there's traffic. So, let's find some."],
  'to The Registry': ['I packed a lunch. And a dinner.'],
  'to sport': ["I'm not late. I'm the sixth man.", "I haven't stretched since the winter."],
  'to home': ['I left the gravy on low. Low, but still.', "Home, please. My couch thinks I'm dead."],
  day: [
    'Sun like this, the boulevard is full by noon.',
    'Too nice out to be on time.',
    'I brought a jacket. It is Massachusetts, you never know.',
    'Somebody on my street is already grilling.',
  ],
  golden: ['This light makes even Squire Road look good.', 'Every phone on the beach is pointed at that sky.'],
  night: [
    "Quiet tonight. I give it five minutes.",
    'He did this on a horse. You have air conditioning.',
    'One lantern means turn left. Kidding.',
    'Best time to be out. All the parking opens up.',
  ],
  rain: [
    'Thank you. My umbrella quit on the corner.',
    "It's not rain. It's the ocean, visiting.",
    "I'm dripping on your seat. I see it. Sorry.",
  ],
  mist: ["Fog's in. The ocean is still there, I checked."],
  group: [
    'We agreed on the place. It only took an hour.',
    "Sorry, we're loud. We're not even trying.",
    'We all live two streets apart. We share everything.',
    'Shotgun. I called it in the group chat.',
    "I'm paying. They owe me from last time.",
    'Everybody in? Count again.',
  ],
  motorcycle: [
    'Do I lean or not lean? Never mind. Leaning.',
    "I'm holding on. Don't read into it.",
    'My hair took forty minutes. It was worth it.',
  ],
  supercar: [
    'Where do my knees go?',
    'My whole street just came out to look.',
    'I have to call somebody. Nobody will believe me.',
    'Is there a way to sit in this that looks good?',
  ],
  limo: ['A limo. For this. All right.', 'I feel like I should wave at people.', 'My grandmother said this day would come.'],
  van: ['Plenty of room. Nobody tell my uncle.', 'I call the back row. I have thoughts to think.', 'I moved apartments twice in a van like this.'],
  suv: ['Look at us, up here over everybody.', 'We could take the whole Sunday dinner in this.', 'Does the third row have its own zip code?'],
  'Police cruiser': ['My neighbors are going to talk about this.', 'I swear I only asked for a ride.'],
};

/** Said on the way, when something happens. `talk` is for when nothing does. */
export const ON_THE_WAY: Lines = {
  talk: [
    "You can't get lost in this city. Only stuck.",
    'That used to be something else. Everything did.',
    'They have been fixing this street my whole life.',
    'Left at the place that is not there anymore.',
    'My aunt lives there. And there. And over there.',
    'If you see a space, take it. We can walk from there.',
    'The best pizza? I am not starting that fight.',
    'I moved away once. For a weekend.',
    'A roundabout is a rotary that went to college.',
    'Nobody signals here. It gives you away.',
    'I had my first job on this corner. It lasted a week.',
    'It is awfully quiet. I do not trust it.',
    'I know a shortcut. It takes longer, but I know it.',
    'I went to school with whoever parked like that.',
    'Everybody waves at my cousin. He does not even live here.',
    'That house was blue for forty years. Now look at it.',
    'They plowed us in every winter. We plowed them back.',
  ],
  bump: [
    'That was my coffee.',
    'I felt that one in my teeth.',
    'Was that us? That was us.',
    "It's fine. I have another shoulder.",
    'My chiropractor says hello.',
    "We don't have to touch everything.",
  ],
  drift: ['Sideways. Sure. Why not.', "I've seen this in movies. It's worse in person.", 'Are the tires supposed to sing?', 'My groceries are a salad now.'],
  fast: [
    'We just passed my whole childhood.',
    "I'm not scared. I just like holding this door.",
    'Paul Revere did this with one horsepower.',
    "At this rate we'll get there yesterday.",
    'The streetlights are turning into one light.',
  ],
  slow: [
    'Take your time. I only live once.',
    'That seagull is walking faster than us.',
    'We could rent an apartment at this light.',
    'Is this driving or parking?',
  ],
  beach: [
    'First public beach in the country. I tell everybody.',
    'Window down. This part is free.',
    'On a clear day you can see Nahant.',
    'Every summer they build sand castles taller than me.',
    'The planes come in right over the water. I still duck.',
  ],
  autopilot: [
    'Nobody is steering. Is nobody steering?',
    'It stops at stop signs. Not from around here, then.',
    'So what is it you do, exactly?',
    'The car drives better than my brother.',
  ],
  rain: ['Puddle. Puddle. That one was a pond.', 'Low tide, high tide, and then this.'],
  night: ['You can hear the beach from here at night.', 'The lights on the water. I never get tired of it.'],
  golden: ['Look at that sky. Not you. You watch the road.'],
  water: ['This is the ocean. I said the other way.', 'My shoes were dry this morning.', 'I did not dress for this.'],
  walk: ['Are you coming back, or do I drive?', "Take your time. It's not like I'm paying. Oh wait."],
  'past Wonderland': ['There was a dog track here. My uncle still mourns.'],
  "past Kelly's": ["There's always a line. It's always worth it."],
  'past Suffolk Downs': ['The horses are gone. The traffic stayed.'],
  'past Bell Circle': ['Bell Circle. Say something nice and merge.'],
  'past Northgate': ['Every errand in the world ends at Northgate.'],
  'past City Hall': ['Somebody has been double-parked here since 1985.'],
  'past Shirley Ave': ["Best food in the city, and I'm not saying which door."],
  'past Della Russo Stadium': ['I ran that track once. Once.'],
  'past The bandstand': ["When there's music here you can hear it on the sand."],
  'past Point of Pines': ['Out here they know every car. They noticed you.'],
};

/** Said on getting out, by how the ride went or where it ended. */
export const GOODBYE: Lines = {
  great: [
    'Perfect. Same time tomorrow?',
    'Right at the curb. A professional.',
    'Quicker than my brother, and he cheats.',
    "That's how you do it. Keep the change.",
    'Smooth. I finished a whole thought.',
    'Best ride on this beach since the Cyclone.',
    'You can drive me to work for the rest of my life.',
  ],
  fine: ["We got here. That's the main thing.", 'Mostly smooth. I will remember the rest.', 'Thanks. That was only a little exciting.', 'Not bad. My grandmother brakes later.'],
  rough: [
    "I'm going to sit on the curb a minute.",
    'You missed a few. Not many.',
    'Everything still attached? Good. Bye.',
    'My neck and I thank you.',
    "I'll walk next time. It was interesting.",
  ],
  late: ['Scenic. Very scenic.', 'I know this town so much better now.', 'I could have knitted a hat. Thanks anyway.', 'We made it before the season changed.'],
  autopilot: ['Nobody to tip. The car did it all.', 'Tell the car I said thanks.', 'Nice and calm. Did you touch the wheel once?', "Very safe. I'd tip the car if it had a hand."],
  group: ['Thanks from all of us. Even the quiet one.', 'Everybody check the seat for your phone.'],
  'to station': ["If there's no train, you'll see me again."],
  'to beach': ["Smell that? That's home."],
  'to food': ["You want anything? Too late, I'm gone."],
  'to home': ["This is me. The one with the porch light."],
  night: ["Get home safe. Or keep going, it's early."],
};

/**
 * The first ride, which shows new players around (src/game/tutorial.ts). Ruby sings at the beach tonight, and she
 * is late. She is made up, and so is the band.
 */
export const FIRST_RIDE = {
  rider: { name: 'Ruby', person: 'ped_f3' },
  /** North of the station, which saves new players the way around the divided road in front of it. */
  from: { name: 'Wonderland', x: 314.5, z: 420.2 },
  food: { name: "Kelly's", x: 915.8, z: -386.7, says: 'Roast beef, extra napkins. Now we hurry.' },
  show: { name: 'The show', x: 303.1, z: 1360.3, says: 'You made it. They were on their third drum solo.' },
  hello: "I'm Ruby. I go on in four minutes.",
  /** Seconds until then. The clock only counts down to a joke. */
  showIn: 240,
  /** What else she says, so many seconds after getting in, and after the food. */
  afterHello: [
    [7, "Kelly's first. I don't sing hungry."],
    [26, "I'm always late. They print it on the poster."],
  ],
  afterFood: [
    [9, 'If you hear a drum solo, that one is about me.'],
    [42, 'I know four songs. They clap for all four.'],
  ],
  /** After the food as well, with the button or the key the player has. */
  boost: { at: 22, touch: "That button says Boost. I'm just reading it.", keys: 'Shift is for boost. I read the manual.' },
} as const;
