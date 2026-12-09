import { CHINA_CITY_COORDS, WORLD_CITY_COORDS } from './chinaCities.js';

interface FootprintTripCities {
  city: string;
  cities?: string[] | null;
}

function cityKey(raw: string): string {
  return raw.trim().replace(/(特别行政区|市)$/u, '').trim();
}

/** Footprints use saved destination fields, never places merely mentioned in a title. */
export function getFootprintCities(trip: FootprintTripCities): string[] {
  const supplied = trip.cities?.filter((city) => typeof city === 'string' && city.trim());
  const cities = supplied?.length ? supplied : [trip.city];
  return [...new Set(cities.flatMap((city) => city.split(/[·・、,，/→\-\s]+/u)).map(cityKey).filter(Boolean))];
}

/** A missing coordinate is explicit; it must not turn into a marker in another city. */
export function getFootprintCityCoord(city: string): [number, number] | null {
  const raw = city.trim();
  const key = cityKey(raw);
  const known = { ...CHINA_CITY_COORDS, ...WORLD_CITY_COORDS };
  if (known[raw]) return known[raw];
  if (known[key]) return known[key];
  const administrativeParent = Object.keys(known)
    .sort((a, b) => b.length - a.length)
    .find((name) => raw.startsWith(`${name}市`) || raw.startsWith(name) && raw.endsWith('自治州'));
  return administrativeParent ? known[administrativeParent] : null;
}
