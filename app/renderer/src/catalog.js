// Pin colors and icons.
export const COLORS = {
  red: '#e0453a', orange: '#ec7f1d', yellow: '#d29b00', green: '#2e9d55', teal: '#12a3a3',
  blue: '#1668e3', indigo: '#4a5fc1', purple: '#8b4fc9', pink: '#d6478c', gray: '#5f6873',
};
export const colorOf = (key) => COLORS[key] || COLORS.red;

// key, Lucide icon, label
export const PIN_ICONS = [
  ['pin', 'map-pin', 'Pin'], ['star', 'star', 'Favorite'], ['home', 'house', 'Home'], ['flag', 'flag', 'Rally point'],
  ['camp', 'tent', 'Camp'], ['shelter', 'warehouse', 'Shelter'], ['water', 'droplet', 'Water'], ['fuel', 'fuel', 'Fuel'],
  ['medical', 'cross', 'Medical'], ['cache', 'package', 'Cache'], ['hazard', 'triangle-alert', 'Hazard'], ['radio', 'radio-tower', 'Radio'],
  ['food', 'utensils', 'Food'], ['store', 'shopping-cart', 'Store'], ['vehicle', 'car', 'Vehicle'], ['parking', 'square-parking', 'Parking'],
  ['summit', 'mountain', 'Summit'], ['woods', 'trees', 'Woods'], ['fish', 'fish', 'Fishing'], ['fire', 'flame', 'Fire'],
  ['safe', 'shield', 'Safe place'], ['lookout', 'binoculars', 'Lookout'], ['boat', 'anchor', 'Boat'], ['air', 'plane', 'Airfield'],
  ['lodging', 'bed', 'Lodging'], ['tools', 'wrench', 'Repair'], ['power', 'zap', 'Power'], ['signal', 'wifi', 'Signal'],
  ['trail', 'footprints', 'Trailhead'], ['photo', 'camera', 'Photo spot'], ['people', 'users', 'People'], ['landmark', 'landmark', 'Landmark'],
  ['bank', 'banknote', 'Cash'], ['church', 'church', 'Church'], ['building', 'building-2', 'Building'], ['bike', 'bike', 'Bike'],
  ['rail', 'train-front', 'Rail'], ['target', 'target', 'Target'], ['locked', 'lock', 'Locked'], ['crossing', 'waves', 'Water crossing'],
];
const byKey = Object.fromEntries(PIN_ICONS.map((p) => [p[0], p]));
export const pinIconName = (key) => (byKey[key] || byKey.pin)[1];
export const pinIconLabel = (key) => (byKey[key] || byKey.pin)[2];

export const KIND_ICON = { state: 'map', country: 'map', city: 'building-2', town: 'house', zip: 'milestone', park: 'trees', water: 'waves', coords: 'crosshair', poi: 'map-pin', address: 'house', street: 'signpost' };
export const KIND_LABEL = { state: 'State', country: 'Country', city: 'City', town: 'Town', zip: 'ZIP code', park: 'Park', water: 'Lake', coords: 'Coordinates', poi: 'Place', address: 'Address', street: 'Street' };

// ---- Points of interest drawn on the map (businesses, services, landmarks) ----
// Each group has one badge color; the label next to the badge uses a matching text color.
export const POI_GROUPS = {
  food: { fill: '#e8731a', light: '#b9560a', dark: '#f5a55c' },
  shop: { fill: '#c98a00', light: '#946500', dark: '#e9bd4a' },
  health: { fill: '#d9423a', light: '#b83029', dark: '#f58a82' },
  nature: { fill: '#2a8f4d', light: '#1f7a3f', dark: '#6fd08f' },
  transit: { fill: '#4a5fc1', light: '#3d4fae', dark: '#98a6f2' },
  civic: { fill: '#66707e', light: '#535c69', dark: '#aab3c0' },
  learn: { fill: '#8a6a43', light: '#74562f', dark: '#d2b48a' },
  stay: { fill: '#8b4fc9', light: '#7339b3', dark: '#c29bee' },
  culture: { fill: '#cf3f85', light: '#b22c6f', dark: '#f08abb' },
  auto: { fill: '#2a74d6', light: '#1f5fb8', dark: '#7fb2f5' },
  safety: { fill: '#34507f', light: '#2b446e', dark: '#9db6e4' },
  water: { fill: '#0f9494', light: '#0b7a7a', dark: '#5fd0d0' },
};
// map data "kind" -> [icon, group]
export const POI_KINDS = {
  restaurant: ['utensils', 'food'], fast_food: ['sandwich', 'food'], cafe: ['coffee', 'food'], bar: ['beer', 'food'], pub: ['beer', 'food'], bakery: ['croissant', 'food'],
  supermarket: ['shopping-cart', 'shop'], convenience: ['shopping-basket', 'shop'], books: ['book-open', 'shop'], beauty: ['scissors', 'shop'], hairdresser: ['scissors', 'shop'],
  electronics: ['smartphone', 'shop'], clothes: ['shirt', 'shop'], hardware: ['hammer', 'shop'], doityourself: ['hammer', 'shop'], department_store: ['store', 'shop'], mall: ['store', 'shop'],
  hospital: ['cross', 'health'], clinic: ['stethoscope', 'health'], doctors: ['stethoscope', 'health'], pharmacy: ['pill', 'health'], dentist: ['stethoscope', 'health'], veterinary: ['paw-print', 'health'],
  park: ['tree-deciduous', 'nature'], forest: ['trees', 'nature'], garden: ['flower-2', 'nature'], beach: ['umbrella', 'nature'], peak: ['mountain', 'nature'], zoo: ['paw-print', 'nature'],
  animal: ['paw-print', 'nature'], bench: ['armchair', 'nature'], camp_site: ['tent', 'nature'], picnic_site: ['utensils', 'nature'], viewpoint: ['binoculars', 'nature'], golf_course: ['flag', 'nature'], nature_reserve: ['trees', 'nature'],
  station: ['train-front', 'transit'], bus_stop: ['bus', 'transit'], bus_station: ['bus', 'transit'], ferry_terminal: ['ship', 'transit'], aerodrome: ['plane', 'transit'], marina: ['anchor', 'transit'],
  townhall: ['landmark', 'civic'], post_office: ['mail', 'civic'], building: ['building-2', 'civic'], toilets: ['toilet', 'civic'], bank: ['banknote', 'civic'], atm: ['banknote', 'civic'],
  place_of_worship: ['church', 'civic'], stadium: ['trophy', 'civic'], fitness_centre: ['dumbbell', 'civic'], sports_centre: ['dumbbell', 'civic'],
  school: ['school', 'learn'], university: ['graduation-cap', 'learn'], college: ['graduation-cap', 'learn'], library: ['library', 'learn'],
  hotel: ['hotel', 'stay'], motel: ['bed', 'stay'], guest_house: ['bed', 'stay'], hostel: ['bed', 'stay'],
  attraction: ['star', 'culture'], museum: ['landmark', 'culture'], theatre: ['drama', 'culture'], artwork: ['palette', 'culture'], cinema: ['film', 'culture'],
  fuel: ['fuel', 'auto'], charging_station: ['plug-zap', 'auto'], car_repair: ['wrench', 'auto'], parking: ['square-parking', 'auto'],
  police: ['shield', 'safety'], fire_station: ['flame', 'safety'], ranger_station: ['shield', 'safety'], shelter: ['warehouse', 'safety'],
  drinking_water: ['glass-water', 'water'], water_point: ['droplet', 'water'], spring: ['droplet', 'water'],
};
