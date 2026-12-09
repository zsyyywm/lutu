import type {Place} from '../sdk/models.js';
import {getFootprintCityCoord} from './footprintCities.js';

export interface MapDropSelection {
  longitude:number;
  latitude:number;
  matchedPlace:Place|null;
  nearbyPlaces:Array<{place:Place;distanceMeters:number}>;
}

export function nearbyMapCandidates(longitude:number,latitude:number,city:string,places:Place[],radius=2500){
  const seen=new Set<string>();
  const cityKey=(value:string)=>value.trim().replace(/市$/,'');
  const requestedCity=getFootprintCityCoord(city);
  return places.filter(place=>{
    if(!place.id||seen.has(place.id)||!Number.isFinite(place.longitude)||Math.abs(place.longitude)>180||!Number.isFinite(place.latitude)||Math.abs(place.latitude)>90)return false;
    if(!place.city)return false;
    const suppliedCity=getFootprintCityCoord(place.city);
    if(cityKey(place.city)!==cityKey(city)&&!(requestedCity&&suppliedCity&&requestedCity[0]===suppliedCity[0]&&requestedCity[1]===suppliedCity[1]))return false;
    seen.add(place.id);return true;
  }).map(place=>({place,distanceMeters:Math.round(Math.hypot(
    (place.longitude-longitude)*111000*Math.cos((place.latitude+latitude)*Math.PI/360),
    (place.latitude-latitude)*111000,
  ))})).filter(item=>item.distanceMeters<=radius).sort((a,b)=>a.distanceMeters-b.distanceMeters).slice(0,10);
}

/** A distance-ranked candidate never establishes the identity of a clicked map position. */
export function createMapDrop(longitude:number,latitude:number,city:string,places:Place[]):MapDropSelection {
  return {longitude,latitude,matchedPlace:null,nearbyPlaces:nearbyMapCandidates(longitude,latitude,city,places)};
}

export function customMapPlace(drop:MapDropSelection,name:string,address:string,city:string):Place {
  if(!name.trim())throw new Error('请输入自定义地点名称');
  return {id:`MAP_PIN_${crypto.randomUUID()}`,name:name.trim(),address:address.trim()||`${city}（${drop.longitude.toFixed(4)}, ${drop.latitude.toFixed(4)}）`,
    longitude:drop.longitude,latitude:drop.latitude,city,adcode:null,type:'地图自选地点',imageUrls:[],source:'USER_MAP_PICK'};
}

/** One selection scope spans map clicks, search, closing a card, and day/city changes. */
export class MapSelectionRequests {
  private version=0;
  begin(){return ++this.version;}
  invalidate(){this.version++;}
  isCurrent(version:number){return version===this.version;}
}
