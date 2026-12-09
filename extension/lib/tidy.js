// Calmer titles, done here with no third-party service: words in shouting capitals become
// normal words. Known acronyms stay.

const MIN_SHOUT_LETTERS = 3;
const ACRONYMS = new Set(
  ("AI UK US USA NASA ISS EU TV GPS LTE CPU GPU RAM PC DIY NYC OLED CEO GTA LRT VFX " +
    "DDOS IT OK UHD HDR EV BBC AJ NBA NFL PSG MKBHD MKBHQ GOAT UFO LEGO RGB USB SSD").split(" "),
);

// Turn shouting words into normal words. A title with no shouting stays as it is.
export function calmTitle(title) {
  const words = title.split(" ");
  const calmed = words.map(calmWord);
  if (calmed.every((word, index) => word === words[index])) return title;
  const text = calmed.join(" ");
  const capital = text.slice(0, 1).toUpperCase() + text.slice(1);
  return capital.replace(/(: )([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
}

function calmWord(word) {
  if (/\p{Nd}/u.test(word)) return word; // Model names such as ESP32-S3 or RTX4090 are not shouting.
  const letters = word.replace(/[^A-Za-z]/g, "");
  const shouting = letters.length >= MIN_SHOUT_LETTERS && /^[A-Z]+$/.test(letters);
  return shouting && !ACRONYMS.has(letters) ? word.toLowerCase() : word;
}
