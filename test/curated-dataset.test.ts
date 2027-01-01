import { isURL } from "validator";
import categories from "../src/seeder/categories.json";
import peopleData from "../src/seeder/curated/people.json";
import { seedUsers } from "../src/seeder/seedUsers";
import {
  curatedCategoryNames,
  curatedEvents,
  curatedPeople,
  CuratedCountry,
  parseCountry,
  parseLanguage,
} from "../src/seeder/curated";

interface CityBounds {
  country: CuratedCountry;
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
}

const CITY_BOUNDS: Record<string, CityBounds> = {
  CABA: {
    country: "AR",
    minLatitude: -34.72,
    maxLatitude: -34.52,
    minLongitude: -58.55,
    maxLongitude: -58.32,
  },
  Córdoba: {
    country: "AR",
    minLatitude: -31.52,
    maxLatitude: -31.3,
    minLongitude: -64.32,
    maxLongitude: -64.1,
  },
  Rosario: {
    country: "AR",
    minLatitude: -33.06,
    maxLatitude: -32.85,
    minLongitude: -60.75,
    maxLongitude: -60.58,
  },
  Mendoza: {
    country: "AR",
    minLatitude: -33.02,
    maxLatitude: -32.78,
    minLongitude: -68.95,
    maxLongitude: -68.7,
  },
  "La Plata": {
    country: "AR",
    minLatitude: -35.0,
    maxLatitude: -34.84,
    minLongitude: -58.1,
    maxLongitude: -57.85,
  },
  CDMX: {
    country: "MX",
    minLatitude: 19.2,
    maxLatitude: 19.6,
    minLongitude: -99.3,
    maxLongitude: -98.95,
  },
  Puebla: {
    country: "MX",
    minLatitude: 18.95,
    maxLatitude: 19.15,
    minLongitude: -98.3,
    maxLongitude: -98.1,
  },
  Guadalajara: {
    country: "MX",
    minLatitude: 20.55,
    maxLatitude: 20.75,
    minLongitude: -103.45,
    maxLongitude: -103.25,
  },
  "New York": {
    country: "US",
    minLatitude: 40.47,
    maxLatitude: 40.92,
    minLongitude: -74.26,
    maxLongitude: -73.7,
  },
  "Los Angeles": {
    country: "US",
    minLatitude: 33.7,
    maxLatitude: 34.34,
    minLongitude: -118.68,
    maxLongitude: -118.15,
  },
  Chicago: {
    country: "US",
    minLatitude: 41.64,
    maxLatitude: 42.03,
    minLongitude: -87.94,
    maxLongitude: -87.52,
  },
  Austin: {
    country: "US",
    minLatitude: 30.14,
    maxLatitude: 30.52,
    minLongitude: -97.94,
    maxLongitude: -97.56,
  },
  Miami: {
    country: "US",
    minLatitude: 25.6,
    maxLatitude: 25.9,
    minLongitude: -80.32,
    maxLongitude: -80.13,
  },
  Seattle: {
    country: "US",
    minLatitude: 47.48,
    maxLatitude: 47.73,
    minLongitude: -122.44,
    maxLongitude: -122.24,
  },
};

const US_CITIES = [
  "New York",
  "Los Angeles",
  "Chicago",
  "Austin",
  "Miami",
  "Seattle",
];

const DATE_FLOOR = new Date("2026-09-01T00:00:00.000Z");
const DATE_CEILING = new Date("2026-12-20T23:59:59.000Z");
const NEW_YEAR = new Date("2027-01-01T00:00:00.000Z");

const VOSEO_PATTERN =
  /(?<![\p{L}])(traé|llevá|seguís|tenés|podés|sabés|querés|hacé|decí|salí|poné|tené|vení|andá|mirá|fijate|probá|anotate|sumate|avisá|tomá|usá|dejá|empezá|terminá|comprá|reservá|escribí|elegí|pedí|disfrutá|guardá|sacá|subí|volvé|quedate|llevate|acordate|el año que viene)(?![\p{L}])/iu;
const VOS_PATTERN = /(?<![\p{L}])vos(?![\p{L}])/iu;
const VOSEO_SAMPLES = [
  "Traé tu tapete o toalla; la clase dura una hora y media",
  "Llevá agua, el sol pega desde las nueve.",
  "Las pantallas de subtítulos ayudan mucho si no seguís la letra italiana.",
  "Ojalá haya más talleres para chicos el año que viene.",
  "Hacé la fila temprano y vení con ropa cómoda.",
  "Andá temprano, que se llena.",
  "Vos podés anotarte en la lista.",
];
const TUTEO_SAMPLES = [
  "Trae tu tapete o toalla; la clase dura una hora y media",
  "Lleva agua, el sol pega desde las nueve.",
  "Las pantallas de subtítulos ayudan mucho si no sigues la letra italiana.",
  "Ojalá haya más talleres para chicos el próximo año.",
  "Haz la fila temprano y ven con ropa cómoda.",
  "Ve temprano, que se llena.",
  "Tú puedes anotarte en la lista.",
];
const SPANISH_MARKERS = [
  "el",
  "la",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "de",
  "del",
  "que",
  "en",
  "y",
  "es",
  "por",
  "para",
  "sobre",
  "entre",
  "cuando",
  "donde",
  "también",
  "desde",
  "hasta",
  "hay",
  "muy",
  "más",
  "pero",
  "como",
  "su",
  "sus",
  "al",
  "nos",
  "ya",
  "este",
  "esta",
  "esto",
  "ese",
  "esa",
  "eso",
  "cada",
  "todo",
  "toda",
  "todos",
  "todas",
  "fue",
  "han",
  "hemos",
  "ellos",
  "ellas",
  "nosotros",
  "ustedes",
  "usted",
  "tú",
  "porque",
  "aunque",
  "mientras",
  "siempre",
  "nunca",
  "ahora",
  "hoy",
  "mañana",
  "ayer",
  "aquí",
  "allí",
  "entonces",
  "gracias",
  "hola",
  "vamos",
  "noche",
  "entrada",
  "evento",
  "gente",
  "música",
  "quiero",
  "tienen",
  "pueden",
];
const SPANISH_MARKER_PATTERN = new RegExp(
  `(?<![\\p{L}])(${SPANISH_MARKERS.join("|")})(?![\\p{L}])`,
  "iu",
);
const SPANISH_SAMPLES = [
  "La acústica de la sala es impecable, volvería sin dudarlo.",
  "El programa con Piazzolla fue lo mejor de la noche.",
  "Ojalá haya más talleres para chicos el año que viene.",
  "Traé tu tapete o toalla; la clase dura una hora y media",
  "Vos podés anotarte en la lista.",
  "Hacé la fila temprano y vení con ropa cómoda.",
];
const ENGLISH_SAMPLES = [
  "Late Set Jazz at the Blue Note",
  "Morning Kayak Tour on Lake Union",
  "Cinespia Screening of Casablanca at Hollywood Forever",
  "Doors open thirty minutes before the first set and the kitchen keeps serving dinner until last call.",
  "Bring a jacket, it gets chilly after sunset.",
  "A guided flight of six house beers is served in the Kedzie taproom.",
  "Classic film, warm night, and a well-run line at the gate.",
];

function flagsSpanish(text: string): boolean {
  return (
    SPANISH_MARKER_PATTERN.test(text) ||
    VOSEO_PATTERN.test(text) ||
    VOS_PATTERN.test(text)
  );
}

function personCity(address: string): string {
  return address.split(",").pop()?.trim() ?? "";
}

function eventIdentity(entry: {
  title: string;
  start_date: string;
  location: string;
}): string {
  return `${entry.title}|${entry.start_date}|${entry.location}`;
}

describe("curated seed dataset quality", () => {
  it("ships 30-34 people with realistic US and Latin American identities", () => {
    expect(curatedPeople.length).toBeGreaterThanOrEqual(30);
    expect(curatedPeople.length).toBeLessThanOrEqual(34);

    const oldUsernames = new Set(
      seedUsers().map((user) => user.username.toLowerCase()),
    );
    const usernames = new Set<string>();
    const emails = new Set<string>();

    for (const person of curatedPeople) {
      expect(person.username).not.toBe("");
      expect(usernames.has(person.username)).toBe(false);
      usernames.add(person.username);
      expect(oldUsernames.has(person.username.toLowerCase())).toBe(false);

      const email = person.email.toLowerCase();
      expect(email).toMatch(/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/);
      expect(email).not.toContain("@example.");
      expect(email).not.toMatch(/@(test|localhost|invalid)\./);
      expect(emails.has(email)).toBe(false);
      emails.add(email);

      expect(person.first_name.trim()).not.toBe("");
      expect(person.last_name.trim()).not.toBe("");
      expect(["AR", "MX", "US"]).toContain(person.country);
      expect(person.language).toBe(person.country === "US" ? "en" : "es");
      expect(person.preferences.length).toBeGreaterThan(0);
      for (const preference of person.preferences) {
        expect(categories).toContain(preference);
      }
      expect(Number.isNaN(new Date(person.birthdate).getTime())).toBe(false);
      if (person.country === "US") {
        expect(person.profile_img).toBeDefined();
      }
      if (person.profile_img) {
        expect(isURL(person.profile_img)).toBe(true);
        expect(person.profile_img.toLowerCase()).not.toContain("pixabay");
      }
    }

    for (const raw of peopleData) {
      expect(Object.keys(raw)).not.toContain("password");
    }

    const usPeople = curatedPeople.filter((person) => person.country === "US");
    expect(usPeople.length).toBeGreaterThanOrEqual(8);
    expect(usPeople.length).toBeLessThanOrEqual(12);
  });

  it("ships 22-24 past events across AR, MX and US cities", () => {
    expect(curatedEvents.length).toBeGreaterThanOrEqual(22);
    expect(curatedEvents.length).toBeLessThanOrEqual(24);

    const identities = new Set<string>();
    const usernames = new Set(curatedPeople.map((person) => person.username));
    const peopleByUsername = new Map(
      curatedPeople.map((person) => [person.username, person]),
    );
    const arCities = new Set<string>();
    const mxCities = new Set<string>();
    const usCities = new Set<string>();
    let argentinaEvents = 0;
    let mexicoEvents = 0;
    let usEvents = 0;

    for (const event of curatedEvents) {
      const identity = eventIdentity(event);
      expect(identities.has(identity)).toBe(false);
      identities.add(identity);

      expect(["AR", "MX", "US"]).toContain(event.country);
      if (event.country === "AR") {
        argentinaEvents += 1;
        arCities.add(event.city);
      } else if (event.country === "MX") {
        mexicoEvents += 1;
        mxCities.add(event.city);
      } else {
        usEvents += 1;
        usCities.add(event.city);
      }

      const start = new Date(event.start_date);
      const end = new Date(event.end_date);
      expect(start.getTime()).toBeLessThan(end.getTime());
      expect(start.getTime()).toBeGreaterThanOrEqual(DATE_FLOOR.getTime());
      expect(end.getTime()).toBeLessThanOrEqual(DATE_CEILING.getTime());
      expect(end.getTime()).toBeLessThan(NEW_YEAR.getTime());

      expect(categories).toContain(event.category);
      expect(event.title.trim().length).toBeGreaterThan(5);
      expect(event.description.trim().length).toBeGreaterThan(20);
      expect(event.location.trim().length).toBeGreaterThan(5);

      const bounds = CITY_BOUNDS[event.city];
      expect(bounds).toBeDefined();
      expect(bounds.country).toBe(event.country);
      expect(event.latitude).toBeGreaterThanOrEqual(bounds.minLatitude);
      expect(event.latitude).toBeLessThanOrEqual(bounds.maxLatitude);
      expect(event.longitude).toBeGreaterThanOrEqual(bounds.minLongitude);
      expect(event.longitude).toBeLessThanOrEqual(bounds.maxLongitude);

      expect(isURL(event.img)).toBe(true);
      expect(event.img.toLowerCase()).not.toContain("pixabay");

      expect(usernames.has(event.createdBy)).toBe(true);
      const organizer = peopleByUsername.get(event.createdBy);
      expect(organizer?.country).toBe(event.country);
      expect(personCity(organizer?.address ?? "")).toBe(event.city);

      expect(event.attendees.length).toBeGreaterThanOrEqual(3);
      expect(new Set(event.attendees).size).toBe(event.attendees.length);
      const attendeeSet = new Set(event.attendees);
      for (const attendee of event.attendees) {
        expect(usernames.has(attendee)).toBe(true);
      }

      expect(event.comments.length).toBeGreaterThan(0);
      const commenters = new Set<string>();
      for (const comment of event.comments) {
        expect(usernames.has(comment.username)).toBe(true);
        expect(attendeeSet.has(comment.username)).toBe(true);
        expect(commenters.has(comment.username)).toBe(false);
        commenters.add(comment.username);
        expect(comment.text.trim().length).toBeGreaterThan(10);
      }

      expect(event.ratings.length).toBeGreaterThan(0);
      const raters = new Set<string>();
      for (const rating of event.ratings) {
        expect(usernames.has(rating.username)).toBe(true);
        expect(attendeeSet.has(rating.username)).toBe(true);
        expect(raters.has(rating.username)).toBe(false);
        raters.add(rating.username);
        expect(Number.isInteger(rating.rating)).toBe(true);
        expect(rating.rating).toBeGreaterThanOrEqual(1);
        expect(rating.rating).toBeLessThanOrEqual(5);
      }

      if (event.country === "MX") {
        const mexicanCopy = [
          event.title,
          event.description,
          ...event.comments.map((comment) => comment.text),
        ];
        for (const text of mexicanCopy) {
          expect(text).not.toMatch(VOSEO_PATTERN);
          expect(text).not.toMatch(VOS_PATTERN);
        }
      }

      if (event.country === "US") {
        const americanCopy = [
          event.title,
          event.description,
          ...event.comments.map((comment) => comment.text),
        ];
        for (const text of americanCopy) {
          expect(flagsSpanish(text)).toBe(false);
        }
      }

      if (event.link_to_pay !== undefined) {
        expect(isURL(event.link_to_pay)).toBe(true);
      }
      if (event.deadline_to_pay !== undefined) {
        expect(new Date(event.deadline_to_pay).getTime()).toBeLessThan(
          start.getTime(),
        );
      }
    }

    expect(argentinaEvents).toBeGreaterThanOrEqual(7);
    expect(mexicoEvents).toBeGreaterThanOrEqual(5);
    expect(usEvents).toBeGreaterThanOrEqual(6);
    expect(usEvents).toBeLessThanOrEqual(8);
    expect(usCities.size).toBeGreaterThanOrEqual(3);
    for (const city of usCities) {
      expect(US_CITIES).toContain(city);
    }
    expect(arCities).toEqual(
      new Set(["CABA", "Córdoba", "Rosario", "Mendoza", "La Plata"]),
    );
    expect(mxCities).toEqual(new Set(["CDMX", "Puebla", "Guadalajara"]));
  });

  it("defines US city bounds for the six curated US cities", () => {
    for (const city of US_CITIES) {
      const bounds = CITY_BOUNDS[city];
      expect(bounds.country).toBe("US");
      expect(bounds.maxLatitude).toBeGreaterThan(bounds.minLatitude);
      expect(bounds.maxLongitude).toBeGreaterThan(bounds.minLongitude);
    }
  });

  it("flags Spanish markers and accepts American English copy", () => {
    for (const sample of SPANISH_SAMPLES) {
      expect(flagsSpanish(sample)).toBe(true);
    }
    for (const sample of ENGLISH_SAMPLES) {
      expect(flagsSpanish(sample)).toBe(false);
    }
  });

  it("accepts US and en codes and rejects other country and language codes", () => {
    expect(parseCountry("AR", "sample")).toBe("AR");
    expect(parseCountry("MX", "sample")).toBe("MX");
    expect(parseCountry("US", "sample")).toBe("US");
    expect(() => parseCountry("BR", "sample")).toThrow(
      "sample.country must be AR, MX or US",
    );
    expect(parseLanguage("es", "sample")).toBe("es");
    expect(parseLanguage("en", "sample")).toBe("en");
    expect(() => parseLanguage("pt", "sample")).toThrow(
      "sample.language must be es or en",
    );
  });

  it("flags voseo forms, including accented ones, and accepts tuteo", () => {
    for (const sample of VOSEO_SAMPLES) {
      expect(VOSEO_PATTERN.test(sample) || VOS_PATTERN.test(sample)).toBe(true);
    }
    for (const sample of TUTEO_SAMPLES) {
      expect(VOSEO_PATTERN.test(sample)).toBe(false);
      expect(VOS_PATTERN.test(sample)).toBe(false);
    }
  });

  it("references only categories present in categories.json", () => {
    const names = curatedCategoryNames();
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(categories).toContain(name);
    }
  });
});
