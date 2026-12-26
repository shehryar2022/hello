import heroImg from '../assets/images/be_login_hero_1798283065801.jpg';
import propTowerImg from '../assets/images/prop_luxury_penthouse_1798283065097.jpg';
import propSkylineImg from '../assets/images/login_city_island_1795980594480.jpg';
import economySedanImg from '../assets/images/veh_economy_sedan_1798283065948.jpg';
import luxurySupercarImg from '../assets/images/veh_luxury_supercar_1798283066097.jpg';
import streetBikeImg from '../assets/images/veh_street_bike_1798283066631.jpg';
import privateJetImg from '../assets/images/veh_private_jet_1798283065888.jpg';
import winterFestivalImg from '../assets/images/winter_festival_banner_1796664671963.jpg';
import winterSnowmanImg from '../assets/images/winter_snowman_crest_1796664673189.jpg';
import winterCastleImg from '../assets/images/winter_frozen_castle_1796664671969.jpg';
import rewardsTreasureImg from '../assets/images/rewards_treasure_3d_1795980595202.jpg';
import type { PropertyCatalogItem, VehicleCatalogItem } from './config';

export const HERO_IMAGE = heroImg;
export const SKYLINE_IMAGE = propSkylineImg;
export const WINTER_BANNER_IMAGE = winterFestivalImg;
export const WINTER_SNOWMAN_IMAGE = winterSnowmanImg;
export const WINTER_CASTLE_IMAGE = winterCastleImg;
export const TREASURE_IMAGE = rewardsTreasureImg;

const VEHICLE_ASSET_MAP: Record<VehicleCatalogItem['imageKey'], string> = {
  economySedan: economySedanImg,
  luxurySupercar: luxurySupercarImg,
  streetBike: streetBikeImg,
  privateJet: privateJetImg,
};

const PROPERTY_ASSET_MAP: Record<PropertyCatalogItem['imageKey'], string> = {
  propTower: propTowerImg,
  propSkyline: propSkylineImg,
};

export function getVehicleImage(key: VehicleCatalogItem['imageKey']): string {
  return VEHICLE_ASSET_MAP[key] || economySedanImg;
}

export function getPropertyImage(key: PropertyCatalogItem['imageKey']): string {
  return PROPERTY_ASSET_MAP[key] || propTowerImg;
}
