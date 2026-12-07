import React, { memo, useState } from 'react';
import { RARITY_META, STICKERS } from '../../game/constants';
import { flagLargeUrl, flagUrl, sanitizeCountryCode } from '../../game/rules';
import type {
  BoosterId,
  CosmeticCategory,
  NotificationItem,
  PolicyCategoryId,
  SubscriptionTierId,
  TabId,
  TechCategory,
} from '../../game/types';
import {
  AlertTriangle,
  Award,
  BadgeCheck,
  Banknote,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coins,
  Compass,
  Crown,
  Eye,
  Factory,
  Flame,
  FlaskConical,
  Gem,
  Gift,
  Globe,
  Hammer,
  HeartPulse,
  Home,
  Landmark,
  Layers,
  Lock,
  Mail,
  Megaphone,
  Package,
  Palette,
  Rocket,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  TrendingUp,
  Trophy,
  Tv,
  UserCheck,
  UserPlus,
  Waves,
  Wheat,
  Wrench,
  Zap,
} from './IconExportsCore';
import {
  Anchor,
  Atom,
  BatteryCharging,
  Bird,
  Bot,
  Brain,
  Bus,
  Cpu,
  Database,
  Dna,
  Dog,
  Droplets,
  Feather,
  FileText,
  Fish,
  Fuel,
  GraduationCap,
  HeartHandshake,
  Hospital,
  KeyRound,
  Leaf,
  Orbit,
  Plane,
  PlaneTakeoff,
  Rabbit,
  Radio,
  Scale,
  School,
  Ship,
  ShoppingBag,
  ShoppingCart,
  Siren,
  Snowflake,
  Sprout,
  Stethoscope,
  Store,
  TrainFront,
  Trees,
  Truck,
  Turtle,
  Warehouse,
  Wind,
} from './GeneralIcons';
import { BuddyCoinIcon } from './CurrencyAndHeroIcons';

export const TabIcon: React.FC<{ tab: TabId; size?: number; active?: boolean }> = memo(({
  tab,
  size = 18,
  active,
}) => {
  switch (tab) {
    case 'home':
      return <Home size={size} strokeWidth={2.05} active={active} />;
    case 'build':
      return <Building2 size={size} strokeWidth={2.05} active={active} />;
    case 'gov':
      return <TrendingUp size={size} strokeWidth={2.05} active={active} />;
    case 'policy':
      return <SlidersHorizontal size={size} strokeWidth={2.05} active={active} />;
    case 'rivals':
      return <Trophy size={size} strokeWidth={2.05} active={active} />;
    case 'stickers':
      return <Sparkles size={size} strokeWidth={2.05} active={active} />;
    case 'trade':
      return <Gift size={size} strokeWidth={2.05} active={active} />;
    case 'quest':
      return <Award size={size} strokeWidth={2.05} active={active} />;
    case 'ads':
      return <Tv size={size} strokeWidth={2.05} active={active} />;
    case 'events':
      return <Snowflake size={size} strokeWidth={2.05} active={active} />;
    case 'shop':
      return <Gem size={size} strokeWidth={2.05} active={active} />;
    case 'whatsnew':
      return <Megaphone size={size} strokeWidth={2.05} active={active} />;
  }
});

export const BuildingIcon: React.FC<{
  id: string;
  size?: number;
  color?: string;
  active?: boolean;
  className?: string;
}> = memo(({ id, size = 24, color = 'currentColor', active, className }) => {
  const props = { size, strokeWidth: 1.95, color, active, className };
  switch (id) {
    case 'farms':
    case 'grain_mega_complex':
      return <Wheat {...props} />;
    case 'greenhouses':
    case 'commercial_greenhouse':
    case 'agri_research_center':
      return <Sprout {...props} />;
    case 'food_plant':
    case 'dairy_plant':
      return <Package {...props} />;
    case 'automated_farm_complex':
      return <Truck {...props} />;
    case 'aquaculture_hub':
      return <Fish {...props} />;
    case 'small_factory':
    case 'mfg_plant':
    case 'factories':
      return <Factory {...props} />;
    case 'textile_mills':
      return <ShoppingBag {...props} />;
    case 'steel_plants':
    case 'steel_complex':
    case 'heavy_industry':
      return <Hammer {...props} />;
    case 'auto_factory':
    case 'auto_mfg_plant':
      return <Truck {...props} />;
    case 'electronics_factory':
    case 'elec_mfg_plant':
      return <Cpu {...props} />;
    case 'pharma_factory':
      return <FlaskConical {...props} />;
    case 'robotics_facility':
      return <Bot {...props} />;
    case 'aerospace_works':
      return <PlaneTakeoff {...props} />;
    case 'solar_plants':
    case 'adv_solar_station':
      return <Sun {...props} />;
    case 'wind_farms':
    case 'offshore_wind':
      return <Wind {...props} />;
    case 'hydro_plant':
      return <Waves {...props} />;
    case 'nuclear_research_power':
      return <Atom {...props} />;
    case 'battery_mega_facility':
      return <BatteryCharging {...props} />;
    case 'geothermal_plant':
      return <Flame {...props} />;
    case 'power_stations':
      return <Zap {...props} />;
    case 'roads':
    case 'highway_network':
    case 'mega_highway_interchange':
      return <Compass {...props} />;
    case 'railways':
    case 'hs_railway_station':
      return <TrainFront {...props} />;
    case 'ports':
    case 'deep_sea_port':
      return <Anchor {...props} />;
    case 'airports':
    case 'intl_airport_terminal':
      return <Plane {...props} />;
    case 'water_plant':
      return <Waves {...props} />;
    case 'logistics_center':
      return <Warehouse {...props} />;
    case 'telecom_center':
      return <Radio {...props} />;
    case 'smart_transit_hub':
      return <Bus {...props} />;
    case 'small_housing':
    case 'luxury_residences':
    case 'premium_housing':
    case 'affordable_housing':
      return <Home {...props} />;
    case 'eco_homes':
    case 'senior_living':
      return <Trees {...props} />;
    case 'apartments':
    case 'residential_towers':
    case 'smart_housing':
    case 'smart_apartments':
    case 'luxury_district':
      return <Building2 {...props} />;
    case 'markets':
      return <Store {...props} />;
    case 'shopping_centers':
    case 'intl_mall':
    case 'luxury_boulevard':
      return <ShoppingCart {...props} />;
    case 'trading_tower':
      return <TrendingUp {...props} />;
    case 'biz_convention':
      return <Globe {...props} />;
    case 'business_districts':
    case 'corporate_tower':
    case 'corporate_plaza':
    case 'trade_center':
    case 'financial_center':
    case 'intl_hotel':
      return <Building2 {...props} />;
    case 'research_centers':
    case 'central_lab':
    case 'biotech_incubator':
      return <FlaskConical {...props} />;
    case 'tech_parks':
    case 'semiconductor_fab':
      return <Cpu {...props} />;
    case 'data_centers':
    case 'national_data_center':
      return <Database {...props} />;
    case 'ai_research_campus':
      return <Brain {...props} />;
    case 'cybersec_ops_center':
      return <ShieldCheck {...props} />;
    case 'quantum_lab':
      return <Orbit {...props} />;
    case 'schools':
    case 'training_centers':
      return <School {...props} />;
    case 'hospitals':
    case 'adv_medical':
    case 'cancer_research_hospital':
      return <HeartPulse {...props} />;
    case 'specialist_healthcare':
    case 'medtech_institute':
      return <Stethoscope {...props} />;
    case 'universities':
    case 'national_medical_univ':
    case 'intl_edu_campus':
      return <GraduationCap {...props} />;
    case 'police_hq':
    case 'public_safety_hq':
      return <Shield {...props} />;
    case 'fire_dept':
      return <Flame {...props} />;
    case 'emergency_response_center':
      return <Siren {...props} />;
    case 'water_management_facility':
      return <Droplets {...props} />;
    case 'govt_admin':
    case 'smart_govt_complex':
    case 'civic_admin_center':
      return <Landmark {...props} />;
    case 'transit_hub':
      return <Bus {...props} />;
    case 'national_stadium':
      return <Trophy {...props} />;
    case 'national_bank':
      return <Banknote {...props} />;
    case 'convention_center':
    case 'intl_expo_complex':
    case 'world_trade_pavilion':
      return <Globe {...props} />;
    case 'grand_national_monument':
    case 'mega_innovation_district':
      return <Crown {...props} />;
    case 'intel_research_facility':
      return <Eye {...props} />;
    case 'space_center':
    case 'national_space_center':
      return <Rocket {...props} />;
    default:
      return <Building2 {...props} />;
  }
});

export const InfraIcon: React.FC<{ id: string; size?: number }> = memo(({ id, size = 24 }) => {
  const props = { size, strokeWidth: 1.95 };
  switch (id) {
    case 'parl':
      return <Landmark {...props} />;
    case 'gov':
      return <Building2 {...props} />;
    case 'hosp':
    case 'hospital':
      return <Hospital {...props} />;
    case 'sch':
    case 'school':
      return <School {...props} />;
    case 'road':
    case 'highway':
      return <Compass {...props} />;
    case 'hway':
      return <Wrench {...props} />;
    case 'bridge':
    case 'seawall_shield':
      return <Waves {...props} />;
    case 'spaceport':
      return <Rocket {...props} />;
    case 'fusion_grid':
      return <Atom {...props} />;
    case 'metro_loop':
      return <TrainFront {...props} />;
    case 'ai_corridor':
      return <Brain {...props} />;
    case 'trade_canal':
      return <Ship {...props} />;
    default:
      return <Landmark {...props} />;
  }
});

export const GovTypeIcon: React.FC<{ id: string; size?: number }> = memo(({ id, size = 18 }) => {
  const props = { size, strokeWidth: 1.95 };
  switch (id) {
    case 'tech':
      return <FlaskConical {...props} />;
    case 'wlf':
      return <HeartHandshake {...props} />;
    case 'ind':
      return <Factory {...props} />;
    default:
      return <Landmark {...props} />;
  }
});

export const BoosterIcon: React.FC<{ id: BoosterId | string; size?: number }> = memo(({ id, size = 24 }) => {
  const props = { size, strokeWidth: 1.95 };
  switch (id) {
    case 'prod_boost':
      return <Factory {...props} />;
    case 'income_boost':
      return <TrendingUp {...props} />;
    case 'build_speed_boost':
      return <Hammer {...props} />;
    case 'research_boost':
      return <FlaskConical {...props} />;
    case 'tax_boost':
      return <Coins {...props} />;
    case 'emp_boost':
      return <Award {...props} />;
    case 'growth_boost':
      return <Rocket {...props} />;
    default:
      return <Zap {...props} />;
  }
});

export const PolicyCategoryIcon: React.FC<{ id: PolicyCategoryId | string; size?: number }> = memo(({ id, size = 18 }) => {
  const props = { size, strokeWidth: 1.95 };
  switch (id) {
    case 'p_tax':
      return <Coins {...props} />;
    case 'p_ind':
      return <Factory {...props} />;
    case 'p_agr':
      return <Wheat {...props} />;
    case 'p_edu':
      return <GraduationCap {...props} />;
    case 'p_hlth':
      return <HeartPulse {...props} />;
    case 'p_emp':
      return <Award {...props} />;
    case 'p_trd':
    case 'p_mar':
      return <Anchor {...props} />;
    case 'p_nrg':
      return <Sun {...props} />;
    case 'p_inf':
      return <TrainFront {...props} />;
    case 'p_ai':
      return <Brain {...props} />;
    case 'p_fin':
      return <Banknote {...props} />;
    case 'p_def':
    case 'p_dig':
      return <ShieldCheck {...props} />;
    case 'p_env':
      return <Leaf {...props} />;
    case 'p_urb':
    case 'p_hou':
      return <Building2 {...props} />;
    case 'p_sci':
      return <FlaskConical {...props} />;
    case 'p_tou':
      return <Globe {...props} />;
    case 'p_res':
      return <Warehouse {...props} />;
    default:
      return <SlidersHorizontal {...props} />;
  }
});

export const SubIcon: React.FC<{ tier: SubscriptionTierId; size?: number }> = memo(({ tier, size = 24 }) => {
  if (tier === 'daily') return <Clock size={size} strokeWidth={1.95} />;
  if (tier === 'weekly') return <CalendarDays size={size} strokeWidth={1.95} />;
  return <Crown size={size} strokeWidth={1.95} />;
});

export const PolicyIcon: React.FC<{ k: string; size?: number }> = memo(({ k, size = 16 }) => {
  const props = { size, strokeWidth: 1.95 };
  switch (k) {
    case 'tax':
      return <Coins {...props} />;
    case 'fuel':
      return <Flame {...props} />;
    case 'carbon':
      return <Leaf {...props} />;
    case 'luxury':
      return <Gem {...props} />;
    case 'corp':
      return <Building2 {...props} />;
    case 'gst':
      return <ShoppingBag {...props} />;
    case 'prop':
      return <Landmark {...props} />;
    case 'duty':
      return <Anchor {...props} />;
    case 'tourism':
      return <Plane {...props} />;
    case 'digital':
      return <Cpu {...props} />;
    case 'wealth':
      return <Scale {...props} />;
    case 'wel':
      return <HeartPulse {...props} />;
    case 'edu':
      return <GraduationCap {...props} />;
    case 'rd':
      return <FlaskConical {...props} />;
    case 'green':
      return <Sun {...props} />;
    case 'transitSub':
      return <Bus {...props} />;
    default:
      return <SlidersHorizontal {...props} />;
  }
});

export const TechCategoryIcon: React.FC<{
  category: TechCategory | string;
  size?: number;
  color?: string;
}> = memo(({ category, size = 14, color = 'currentColor' }) => {
  const props = { size, strokeWidth: 1.95, color };
  switch (category) {
    case 'ai':
      return <Brain {...props} />;
    case 'robotics':
      return <Bot {...props} />;
    case 'manufacturing':
      return <Wrench {...props} />;
    case 'energy':
      return <Zap {...props} />;
    case 'nuclear':
      return <Atom {...props} />;
    case 'transportation':
      return <TrainFront {...props} />;
    case 'healthcare':
      return <Stethoscope {...props} />;
    case 'education':
      return <GraduationCap {...props} />;
    case 'agriculture':
      return <Wheat {...props} />;
    case 'space':
      return <Rocket {...props} />;
    case 'fintech':
      return <Banknote {...props} />;
    case 'environment':
      return <Leaf {...props} />;
    case 'urban':
      return <Building2 {...props} />;
    case 'military':
      return <Shield {...props} />;
    case 'cybersecurity':
      return <Lock {...props} />;
    case 'biotech':
      return <Dna {...props} />;
    case 'semiconductors':
      return <Cpu {...props} />;
    case 'quantum':
      return <Orbit {...props} />;
    default:
      return <FlaskConical {...props} />;
  }
});

export const StickerCollectionIcon: React.FC<{
  collectionId: string;
  size?: number;
  color?: string;
}> = memo(({ collectionId, size = 14, color = 'currentColor' }) => {
  const props = { size, strokeWidth: 1.95, color };
  switch (collectionId) {
    case 'Royal':
      return <Crown {...props} />;
    case 'Billionaire':
      return <Gem {...props} />;
    case 'National Pride':
      return <Landmark {...props} />;
    case 'Technology':
      return <Bot {...props} />;
    case 'Military Prestige':
      return <ShieldCheck {...props} />;
    case 'Luxury Lifestyle':
      return <Ship {...props} />;
    case 'Space Explorer':
      return <Rocket {...props} />;
    case 'Legendary Achievement':
      return <Trophy {...props} />;
    case 'Animated Reactions':
      return <Sparkles {...props} />;
    case 'Limited Edition':
      return <Star {...props} />;
    default:
      return <Star {...props} />;
  }
});

export const ResourceIcon: React.FC<{
  id: string;
  size?: number;
  color?: string;
}> = memo(({ id, size = 13, color = 'currentColor' }) => {
  const props = { size, strokeWidth: 1.95, color };
  switch (id) {
    case 'oil':
      return <Droplets {...props} />;
    case 'natural_gas':
      return <Flame {...props} />;
    case 'fuel':
      return <Fuel {...props} />;
    case 'clean_energy':
      return <Zap {...props} />;
    case 'iron_ore':
    case 'cement':
      return <Layers {...props} />;
    case 'steel':
    case 'machinery':
      return <Wrench {...props} />;
    case 'construction_materials':
      return <Hammer {...props} />;
    case 'grain':
      return <Wheat {...props} />;
    case 'food':
      return <Package {...props} />;
    case 'fertilizers':
    case 'chemicals':
      return <FlaskConical {...props} />;
    case 'agri_products':
      return <Sprout {...props} />;
    case 'silicon':
    case 'semiconductors':
      return <Cpu {...props} />;
    case 'electronics':
      return <BatteryCharging {...props} />;
    case 'ai_chips':
      return <Brain {...props} />;
    case 'pharmaceuticals':
      return <HeartPulse {...props} />;
    case 'textiles':
      return <ShoppingBag {...props} />;
    case 'vehicles':
      return <Truck {...props} />;
    case 'luxury_goods':
      return <Gem {...props} />;
    default:
      return <Package {...props} />;
  }
});

export const DynamicEventIcon: React.FC<{
  id: string;
  category?: string;
  size?: number;
  color?: string;
}> = memo(({ id, category, size = 18, color = 'currentColor' }) => {
  const props = { size, strokeWidth: 1.95, color };
  switch (id) {
    case 'ev_oil_spike':
      return <Fuel {...props} />;
    case 'ev_power_crunch':
      return <Zap {...props} />;
    case 'ev_bumper_crop':
      return <Wheat {...props} />;
    case 'ev_fdi_boom':
      return <TrendingUp {...props} />;
    case 'ev_tourism_wave':
      return <PlaneTakeoff {...props} />;
    case 'ev_battery_gigafactory':
      return <BatteryCharging {...props} />;
    case 'ev_tech_breakthrough':
      return <Cpu {...props} />;
    case 'ev_infra_emergency':
      return <AlertTriangle {...props} />;
    default:
      if (category === 'energy') return <Zap {...props} />;
      if (category === 'climate') return <Wheat {...props} />;
      if (category === 'tourism') return <Plane {...props} />;
      if (category === 'tech') return <Cpu {...props} />;
      if (category === 'infra') return <Hammer {...props} />;
      return <Globe {...props} />;
  }
});

export const CosmeticItemIcon: React.FC<{
  id?: string;
  category?: CosmeticCategory | 'bundle' | string;
  size?: number;
  color?: string;
  className?: string;
}> = memo(({ id, category, size = 15, color = 'currentColor', className }) => {
  const props = { size, strokeWidth: 1.95, color, className };
  if (id === 'bundle' || id === '🎁' || category === 'bundle') {
    return <Gift {...props} />;
  }
  switch (category) {
    case 'profile_effect':
      return <ShieldCheck {...props} />;
    case 'name_effect':
      return <FileText {...props} />;
    case 'leaderboard_anim':
      return <Crown {...props} />;
    case 'theme':
      return <Palette {...props} />;
    case 'animation':
      return <Zap {...props} />;
    case 'badge':
      return <BadgeCheck {...props} />;
    case 'achievement_fx':
      return <Award {...props} />;
    case 'premium_vfx':
      return <Sparkles {...props} />;
    case 'diamond_asset':
      return <Landmark {...props} />;
    default:
      if (id?.startsWith('frame_')) return <ShieldCheck {...props} />;
      if (id?.startsWith('nfx_')) return <FileText {...props} />;
      if (id?.startsWith('lb_')) return <Crown {...props} />;
      if (id?.startsWith('theme_')) return <Palette {...props} />;
      if (id?.startsWith('anim_')) return <Zap {...props} />;
      if (id?.startsWith('badge_')) return <BadgeCheck {...props} />;
      if (id?.startsWith('achfx_')) return <Award {...props} />;
      if (id?.startsWith('pvfx_')) return <Sparkles {...props} />;
      return <Gem {...props} />;
  }
});

function stickerIconElement(id: string, color: string, size: number) {
  const props = { size, strokeWidth: 1.95, color };
  switch (id) {
    case 'bee':
    case 'ant':
      return <Sprout {...props} />;
    case 'crab':
    case 'octo':
      return <Waves {...props} />;
    case 'ram':
    case 'bull':
      return <TrendingUp {...props} />;
    case 'bear':
      return <Shield {...props} />;
    case 'camel':
    case 'horse':
      return <Compass {...props} />;
    case 'wolf':
    case 'fox':
      return <Dog {...props} />;
    case 'mouse':
    case 'rabbit':
      return <Rabbit {...props} />;
    case 'frog':
      return <Leaf {...props} />;
    case 'lion':
    case 'tiger':
      return <Award {...props} />;
    case 'falcon':
    case 'owl':
    case 'peacock':
      return <Bird {...props} />;
    case 'shark':
    case 'whale':
      return <Fish {...props} />;
    case 'ele':
      return <Factory {...props} />;
    case 'panda':
      return <HeartHandshake {...props} />;
    case 'gor':
      return <Award {...props} />;
    case 'dragon':
      return <Flame {...props} />;
    case 'phoenix':
      return <Feather {...props} />;
    case 'uni':
      return <Sparkles {...props} />;
    case 'crown':
      return <Crown {...props} />;
    case 'rocket':
      return <Rocket {...props} />;
    case 'dia':
      return <Gem {...props} />;
    case 'turtle':
      return <Turtle {...props} />;
    case 'dove':
      return <Bird {...props} />;
    case 'pegasus':
      return <Feather {...props} />;
    case 'sphinx':
      return <Landmark {...props} />;
    case 'atlas':
      return <Globe {...props} />;
    case 'nebula':
    case 'qubit':
      return <Orbit {...props} />;
    case 'scepter':
    case 'throne':
    case 'tiara':
      return <Crown {...props} />;
    case 'sigil':
    case 'aegis':
      return <ShieldCheck {...props} />;
    case 'bullion':
    case 'ledger':
      return <Coins {...props} />;
    case 'vault_key':
      return <KeyRound {...props} />;
    case 'penthouse':
      return <Building2 {...props} />;
    case 'ticker':
      return <Bell {...props} />;
    case 'arch':
    case 'torch':
      return <Landmark {...props} />;
    case 'olive':
      return <Leaf {...props} />;
    case 'chip':
      return <Cpu {...props} />;
    case 'neural':
      return <Brain {...props} />;
    case 'drone':
    case 'shuttle':
    case 'lunar_base':
    case 'mars_rover':
    case 'rx_rocket_launch':
      return <Rocket {...props} />;
    case 'wings':
      return <PlaneTakeoff {...props} />;
    case 'compass':
    case 'comet':
      return <Compass {...props} />;
    case 'yacht':
      return <Ship {...props} />;
    case 'chronograph':
      return <Clock {...props} />;
    case 'champagne':
    case 'rx_spark':
    case 'rx_applause':
      return <Sparkles {...props} />;
    case 'laurel':
      return <Trophy {...props} />;
    case 'eternal_star':
    case 'v2_horizon_seal':
      return <Star {...props} />;
    case 'rx_boom':
      return <Flame {...props} />;
    case 'v2_founder_prism':
      return <Gem {...props} />;
    default:
      return <Star {...props} />;
  }
}

export const StickerArt: React.FC<{ id: string; size?: number }> = memo(({ id, size = 34 }) => {
  const def = STICKERS.find((s) => s.id === id);
  const rarity = def?.r || 1;
  const [, color] = RARITY_META[rarity];

  return (
    <span
      className="stk-badge lg-sticker-glass"
      style={{
        width: size + 16,
        height: size + 16,
        borderRadius: 16,
        display: 'inline-grid',
        placeItems: 'center',
        background: `radial-gradient(circle at 28% 22%, ${color}4a, ${color}1a 68%, var(--well-deep))`,
        border: `1.5px solid ${color}88`,
        boxShadow:
          rarity === 3
            ? `inset 0 1px 0 rgba(255,255,255,0.45), 0 6px 16px ${color}40, var(--in)`
            : 'inset 0 1px 0 rgba(255,255,255,0.38), var(--sm), var(--in)',
      }}
      aria-hidden="true"
    >
      {stickerIconElement(id, color, size * 0.72)}
    </span>
  );
});

export const CountryFlag: React.FC<{
  code?: string;
  alt?: string;
  large?: boolean;
  className?: string;
}> = memo(({ code, alt, large = false, className = 'flagimg' }) => {
  const [failed, setFailed] = useState(false);
  const clean = sanitizeCountryCode(code);
  const src = clean ? (large ? flagLargeUrl(clean) : flagUrl(clean)) : '';

  if (!src || failed) {
    return (
      <span
        className={className}
        style={{
          display: 'grid',
          placeItems: 'center',
          background: 'linear-gradient(135deg, var(--clay3), var(--clay2))',
          color: 'var(--tx)',
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.04em',
        }}
        title={alt || clean || 'Nation'}
      >
        {clean || <Globe size={14} />}
      </span>
    );
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt || clean}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
});

export const NotifIcon: React.FC<{ type: NotificationItem['type']; size?: number }> = memo(({ type, size = 18 }) => {
  switch (type) {
    case 'dm':
      return <Mail size={size} color="#5ccbff" />;
    case 'new_offer':
      return <Gift size={size} color="#ffc23d" />;
    case 'accepted':
      return <CheckCircle2 size={size} color="#3fe0b0" />;
    case 'rejected':
    case 'cancelled':
      return <Shield size={size} color="#ff6fa5" />;
    case 'friend_request':
      return <UserPlus size={size} color="#38bdf8" />;
    case 'friend_accepted':
      return <UserCheck size={size} color="#10b981" />;
    case 'streak_maintained':
      return <Flame size={size} color="#f97316" />;
    case 'streak_at_risk':
      return <AlertTriangle size={size} color="#f59e0b" />;
    case 'buddy_coin_reward':
      return <BuddyCoinIcon size={size} />;
    default:
      return <Clock size={size} color="#b9afe2" />;
  }
});

