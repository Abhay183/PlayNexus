// Content reviewed: 665 words, each checked by hand for spelling, category fit and family-friendliness.
// Automated checks (scratchpad wf_check.py) against the system US and UK English dictionaries confirmed every
// word is spelled identically in both, is 4-9 letters, appears once, and that no two list words are anagrams.
// Words whose letters also spell another common English word (e.g. lemon/melon, heart/earth) were removed;
// the few kept have only rare alternatives (whale/wheal, otter/torte). The game additionally accepts any
// list word made of exactly the same letters, so a true twin can never be marked wrong.

/** Commonness tier: 1 = everyday word, 2 = less common (marked "+" below; used on Hard only). */
export type Tier = 1 | 2;
export interface WordEntry { word: string; category: string; tier: Tier }

/** Category -> space-separated words. A trailing "+" marks tier 2. */
const RAW: Record<string, string> = {
  "Animal":
    "tiger rabbit monkey zebra giraffe elephant donkey turtle parrot penguin dolphin whale shark kitten puppy " +
    "camel koala panda otter beaver squirrel hamster lizard beetle butterfly dragonfly octopus jellyfish " +
    "chicken turkey goose duck pigeon sparrow robin falcon eagle ostrich flamingo pelican gorilla cheetah " +
    "leopard jaguar+ buffalo antelope+ kangaroo hedgehog tortoise crocodile alligator hippo+ rhino+ moose " +
    "bison+ llama+ walrus+ ferret+ weasel+ gecko+ toucan+ salmon goldfish starfish frog mouse pony calf crab " +
    "worm moth swan toad mole chimp+ hyena+ lemur+ panther cobra+ python+ vulture+ peacock raven+ heron+ " +
    "stork+ gazelle+ reindeer squid+ shrimp+ puffin+",
  "Food":
    "pasta pizza salad soup cheese butter honey sugar pancake waffle+ noodle carrot potato tomato onion " +
    "garlic pepper lettuce cabbage broccoli spinach celery cucumber pumpkin banana orange cherry apple " +
    "coconut pineapple avocado apricot+ walnut almond peanut cashew+ popcorn sandwich burger sausage muffin " +
    "cupcake pretzel+ porridge+ dumpling+ chocolate vanilla cinnamon+ rice juice coffee cocoa+ milk flour " +
    "bacon toffee ketchup mustard vinegar+ pickle cake radish+ turnip+ raisin+ jelly lemonade custard+ " +
    "meatball crumble+ cookie",
  "Nature":
    "river mountain valley island volcano glacier+ waterfall jungle cave cliff beach pebble boulder+ flower " +
    "tree grass branch acorn root bush fern moss sunset pond swamp lagoon+ seashell tulip daisy cactus bamboo " +
    "willow+ orchid+ seed bloom blossom twig+ meadow+ canyon+ hill sand pine",
  "Science":
    "magnet energy gravity oxygen carbon metal crystal fossil laser battery circuit+ microbe+ cell neuron+ " +
    "physics+ biology chemistry molecule element electron neutron+ formula theory lens prism+ telescope " +
    "liquid acid plasma+ nucleus+ friction+ robot hydrogen+ particle+ genetics+ microchip+ mineral+",
  "Transport":
    "engine train bicycle truck taxi boat yacht+ kayak+ subway scooter tractor wagon submarine carriage " +
    "chariot+ barge+ station airport railway tunnel bridge highway unicycle+ minibus ambulance motorbike " +
    "aircraft sailboat steamboat+",
  "Space":
    "planet comet moon galaxy orbit asteroid eclipse crater+ satellite astronaut universe cosmos+ lunar+ " +
    "solar launch shuttle starlight spaceship alien quasar+ pulsar+ zenith+ rocket meteorite+",
  "Sport":
    "tennis rugby hockey cricket boxing skiing surfing rowing cycling karate archery fencing+ marathon " +
    "javelin+ referee trophy medal stadium athlete diving sailing baseball football climbing wrestling " +
    "dribble+ tackle whistle gymnast+ champion darts badminton swimming jogging yoga triathlon+",
  "Music":
    "guitar piano violin drum trumpet flute cello harp+ banjo+ melody rhythm chorus concert anthem ballad+ " +
    "tempo+ chord lyrics song tune band opera choir orchestra harmony saxophone clarinet trombone xylophone " +
    "drummer guitarist album record stereo speaker keyboard accordion+ harmonica+ symphony+ cymbal+ bagpipes+ " +
    "ukulele+ headphone+",
  "Home":
    "chair sofa pillow blanket carpet curtain window door bathroom garage mirror clock fridge oven kettle " +
    "teapot fork knife towel soap candle basket ladder broom bucket stairs roof chimney attic cushion duvet+ " +
    "wardrobe cupboard hallway balcony fireplace bookcase freezer laundry doormat+ bathtub",
  "Body":
    "head hand foot shoulder thumb wrist ankle heel mouth tongue tooth teeth cheek eyebrow eyelash forehead " +
    "neck chest stomach kidney brain skull muscle skeleton blood bone knuckle eyelid+ eardrum+ eyeball " +
    "nostril+ heartbeat",
  "Job":
    "doctor chef pilot dentist lawyer plumber actor author writer dancer sailor judge waiter cashier banker " +
    "barber butcher tailor florist+ engineer scientist surgeon editor manager librarian mechanic carpenter " +
    "detective reporter coach cleaner driver pianist potter+ sculptor+ architect fisherman lifeguard magician " +
    "juggler+ shepherd+",
  "Weather":
    "storm rain thunder lightning breeze hail drizzle mist rainbow sunshine tornado blizzard monsoon+ " +
    "drought+ humid windy sunny cloudy stormy foggy icicle puddle climate forecast snowflake typhoon+ " +
    "cyclone+ flood chilly snowfall sunbeam+ downpour+ rainfall snowstorm",
  "Clothing":
    "shirt skirt dress jacket scarf glove sock boot sandal sweater hoodie jeans shorts blouse apron belt " +
    "helmet uniform costume pocket button collar sleeve necklace bracelet ribbon bonnet+ mitten cardigan+ " +
    "overalls raincoat tuxedo+ kimono+ poncho+ bikini swimsuit headband slippers",
  "Geography":
    "plateau+ peninsula+ continent equator+ longitude+ border capital country estuary+ tundra+ prairie+ oasis " +
    "compass atlas summit horizon mainland tropics+ highland+ lowland+ wetland+",
  "Tools":
    "hammer wrench drill shovel rake scissors chisel+ ruler trowel+ toolbox lantern anvil+ tongs+ level " +
    "clamp+ sandpaper+ crowbar+ pickaxe+",
  "School":
    "pencil eraser notebook lesson classroom homework library science history spelling alphabet diploma+ exam " +
    "test recess+ backpack crayon chalk desk textbook lecture+ college campus+ lunchbox glue",
  "Art":
    "canvas sketch palette mosaic+ pottery portrait drawing sculpture painting cartoon+ origami+ collage+ " +
    "artwork",
  "Toys & Games":
    "puzzle kite jigsaw domino+ chess balloon puppet doll skipping snowman",
  "Technology":
    "computer laptop screen camera internet website email charger monitor software password network digital " +
    "pixel+ cable browser upload+ webcam+ joystick+ headset+ microwave",
};

export const WORDS: WordEntry[] = Object.entries(RAW).flatMap(([category, list]) =>
  list.split(/\s+/).filter(Boolean).map((t) => ({
    word: t.replace("+", "").toUpperCase(),
    category,
    tier: (t.endsWith("+") ? 2 : 1) as Tier,
  })),
);
