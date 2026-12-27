/**
 * Factual maritime reference data (public knowledge, stable facts):
 * major ports with UN/LOCODE and coordinates, and the Yahoo Finance symbols
 * used for maritime market intelligence. Port entries are static reference
 * data — activity counts are only computed from a connected AIS provider.
 */

export const PORTS = [
  { name: 'Helsinki', locode: 'FIHEL', latitude: 60.16, longitude: 24.96, country: 'Finland' },
  { name: 'Turku', locode: 'FITKU', latitude: 60.44, longitude: 22.23, country: 'Finland' },
  { name: 'Oulu', locode: 'FIOUL', latitude: 65.00, longitude: 25.42, country: 'Finland' },
  { name: 'Shanghai', locode: 'CNSHA', latitude: 31.23, longitude: 121.47, country: 'China' },
  { name: 'Singapore', locode: 'SGSIN', latitude: 1.29, longitude: 103.85, country: 'Singapore' },
  { name: 'Rotterdam', locode: 'NLRTM', latitude: 51.92, longitude: 4.48, country: 'Netherlands' },
  { name: 'Houston', locode: 'USHOU', latitude: 29.74, longitude: -95.36, country: 'United States' },
  { name: 'Los Angeles', locode: 'USLAX', latitude: 33.73, longitude: -118.26, country: 'United States' },
  { name: 'New York / New Jersey', locode: 'USNYC', latitude: 40.67, longitude: -74.04, country: 'United States' },
  { name: 'Santos', locode: 'BRSSZ', latitude: -23.96, longitude: -46.33, country: 'Brazil' },
  { name: 'Jebel Ali', locode: 'AEJEA', latitude: 25.01, longitude: 55.06, country: 'United Arab Emirates' },
  { name: 'Ras Tanura', locode: 'SARTA', latitude: 26.64, longitude: 50.16, country: 'Saudi Arabia' },
  { name: 'Qingdao', locode: 'CNTAO', latitude: 36.07, longitude: 120.38, country: 'China' },
  { name: 'Busan', locode: 'KRPUS', latitude: 35.1, longitude: 129.04, country: 'South Korea' },
  { name: 'Antwerp', locode: 'BEANR', latitude: 51.22, longitude: 4.4, country: 'Belgium' },
  { name: 'Hamburg', locode: 'DEHAM', latitude: 53.54, longitude: 9.98, country: 'Germany' },
  { name: 'Mumbai (Nhava Sheva)', locode: 'INNSA', latitude: 18.95, longitude: 72.95, country: 'India' },
  { name: 'Chennai', locode: 'INMAA', latitude: 13.09, longitude: 80.29, country: 'India' },
  { name: 'Suez Canal (Port Said)', locode: 'EGPSD', latitude: 31.26, longitude: 32.3, country: 'Egypt' },
  { name: 'Bab el-Mandeb approaches', locode: null, latitude: 12.58, longitude: 43.33, country: 'Chokepoint' },
  { name: 'Strait of Hormuz approaches', locode: null, latitude: 26.57, longitude: 56.25, country: 'Chokepoint' },
  { name: 'Balboa', locode: 'PABLB', latitude: 8.94, longitude: -79.56, country: 'Panama' },
  { name: 'Colón', locode: 'PAONX', latitude: 9.36, longitude: -79.9, country: 'Panama' },
  { name: 'Strait of Malacca approaches', locode: null, latitude: 2.5, longitude: 101.5, country: 'Chokepoint' },
  { name: 'Cape of Good Hope route', locode: null, latitude: -34.36, longitude: 18.47, country: 'Chokepoint' },
  { name: 'Panama Canal', locode: null, latitude: 9.1, longitude: -79.7, country:'Chokepoint' },
  { name: 'Suez Canal', locode: null, latitude: 30.5, longitude: 32.35, country:'Chokepoint' },
  { name: 'Turkish Straits approaches', locode: null, latitude: 40.2, longitude: 26.4, country: 'Chokepoint' },
];

/** Yahoo Finance proxies for maritime-linked markets (delayed data via existing provider). */
export const MARKET_INTEL = {
  energy: [
    { symbol: 'CL=F', label: 'WTI Crude' },
    { symbol: 'BZ=F', label: 'Brent Crude' },
    { symbol: 'NG=F', label: 'Natural Gas' },
    { symbol: 'HO=F', label: 'ULSD Heating Oil' },
  ],
  tankerEquities: [
    { symbol: 'FRO', label: 'Frontline' },
    { symbol: 'STNG', label: 'Scorpio Tankers' },
    { symbol: 'INSW', label: 'International Seaways' },
    { symbol: 'DHT', label: 'DHT Holdings' },
    { symbol: 'TNK', label: 'Teekay Tankers' },
  ],
  dryBulkAndContainers: [
    { symbol: 'GOGL', label: 'Golden Ocean' },
    { symbol: 'ZIM', label: 'ZIM Integrated' },
    { symbol: 'SBLK', label: 'Star Bulk' },
    { symbol: 'MATX', label: 'Matson' },
  ],
};

/** AIS capability description used across status banners. */
export const AIS_PROVIDER_INFO = {
  provider: 'aisstream.io',
  websocket: 'wss://stream.aisstream.io/v0/stream',
  envKey: 'AISSTREAM_API_KEY',
  docs: 'https://aisstream.io',
  capabilities: {
    livePositions: true,
    positionHistory: 'session-cache only (server memory)',
    vesselStaticData: true,
    portActivity: 'derived from live positions only',
    historicalTracks: false,
  },
};
