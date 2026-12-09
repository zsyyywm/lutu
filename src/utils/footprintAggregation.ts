import type {TripSummary} from '../sdk/models.js';
import {getFootprintCities,getFootprintCityCoord} from './footprintCities.js';
import {getTripMemoryOverview,type TripMemoryOverview} from './tripMemories.js';

export interface CityFootprint {
  city:string;
  coordinate:[number,number]|null;
  trips:TripSummary[];
  primaryTrip:TripSummary;
  memory:TripMemoryOverview;
}

/** A city is lit by an explicit trip check-in; stop photos/check-ins are independent counts. */
export function aggregateFootprintCities(trips:TripSummary[],readMemory:(id:string)=>TripMemoryOverview=getTripMemoryOverview):CityFootprint[] {
  const byCity=new Map<string,TripSummary[]>();
  const memories=new Map(trips.map(trip=>[trip.id,readMemory(trip.id)]));
  for(const trip of trips)for(const city of getFootprintCities(trip)){
    const cityTrips=byCity.get(city)??[];
    if(!cityTrips.some(value=>value.id===trip.id))cityTrips.push(trip);
    byCity.set(city,cityTrips);
  }
  return [...byCity].map(([city,cityTrips])=>{
    const primaryTrip=cityTrips.find(trip=>memories.get(trip.id)!.completed)??cityTrips[0];
    const source=memories.get(primaryTrip.id)!;
    const all=cityTrips.map(trip=>memories.get(trip.id)!);
    return {city,coordinate:getFootprintCityCoord(city),trips:cityTrips,primaryTrip,memory:{...source,
      completed:all.some(memory=>memory.completed),
      checkedInCount:all.reduce((total,memory)=>total+memory.checkedInCount,0),
      photoCount:all.reduce((total,memory)=>total+memory.photoCount,0),
      previewPhoto:source.previewPhoto??all.find(memory=>memory.previewPhoto)?.previewPhoto??null,
    }};
  });
}
